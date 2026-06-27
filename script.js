/**
 * Smart Faculty Availability System — Control Room Dashboard
 * ------------------------------------------------------------
 * Real-time Firestore onSnapshot, search, analytics, admin auth, simulation.
 * Does not refetch: one listener updates facultyData, stats, cards, and activity log.
 */

// ========== DOM ==========
const facultyGrid = document.getElementById("facultyGrid");
const buildingGrid = document.getElementById("buildingGrid");
const searchInput = document.getElementById("searchInput");
const loadingPlaceholder = document.getElementById("loadingPlaceholder");
const emptyCollectionMsg = document.getElementById("emptyCollectionMsg");
const noSearchMsg = document.getElementById("noSearchMsg");
const totalFacultyEl = document.getElementById("totalFaculty");
const availableFacultyEl = document.getElementById("availableFaculty");
const notAvailableFacultyEl = document.getElementById("notAvailableFaculty");
const availablePctEl = document.getElementById("availablePct");
const notAvailablePctEl = document.getElementById("notAvailablePct");
const activityLogList = document.getElementById("activityLogList");
const simulationButtons = document.getElementById("simulationButtons");
const adminSimulationPanel = document.getElementById("adminSimulationPanel");
const adminLoginLink = document.getElementById("adminLoginLink");
const logoutBtn = document.getElementById("logoutBtn");
const viewCardBtn = document.getElementById("viewCardBtn");
const viewGridBtn = document.getElementById("viewGridBtn");

/** Restore loading UI if a previous Firestore error replaced its contents */
const DEFAULT_LOADING_INNER_HTML = `
    <div class="loading-spinner" aria-hidden="true"></div>
    <p>Loading faculty data...</p>
`;

let facultyData = [];
let facultyDocIds = [];
let timeAgoIntervalId = null;

/** False until the first onSnapshot success runs — drives loading vs content */
let hasReceivedFirstSnapshot = false;

/** Map document id -> last known status; used to detect changes for the activity log */
let prevStatusById = null;

/** Last 5 status-change events (name + locked flag + timestamp) */
let activityLog = [];

/** cards | grid */
let currentView = "cards";

// ========== Time helpers (Firestore Timestamp, Date, or time string) ==========
function parseLastUpdated(lastUpdated) {
    if (!lastUpdated) return null;

    if (lastUpdated instanceof Date && !Number.isNaN(lastUpdated.getTime())) {
        return lastUpdated;
    }

    if (typeof lastUpdated?.toDate === "function") {
        const converted = lastUpdated.toDate();
        return Number.isNaN(converted.getTime()) ? null : converted;
    }

    if (typeof lastUpdated === "object" && typeof lastUpdated.seconds === "number") {
        return new Date(lastUpdated.seconds * 1000);
    }

    if (typeof lastUpdated !== "string") return null;

    const directDate = new Date(lastUpdated);
    if (!Number.isNaN(directDate.getTime())) {
        return directDate;
    }

    const timeMatch = lastUpdated.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (!timeMatch) return null;

    let [, hour, minute, second = "0", meridiem] = timeMatch;
    let hours = parseInt(hour, 10);
    const minutes = parseInt(minute, 10);
    const seconds = parseInt(second, 10);

    if (meridiem) {
        const normalizedMeridiem = meridiem.toUpperCase();
        if (normalizedMeridiem === "AM" && hours === 12) hours = 0;
        if (normalizedMeridiem === "PM" && hours !== 12) hours += 12;
    }

    const parsedDate = new Date();
    parsedDate.setHours(hours, minutes, seconds, 0);

    if (parsedDate.getTime() > Date.now()) {
        parsedDate.setDate(parsedDate.getDate() - 1);
    }

    return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
}

/** Whole minutes since last update; null if unknown */
function getMinutesSinceUpdate(lastUpdated) {
    const updatedAt = parseLastUpdated(lastUpdated);
    if (!updatedAt) return null;
    const diffMs = Date.now() - updatedAt.getTime();
    if (diffMs < 0) return null;
    return Math.floor(diffMs / 60000);
}

/**
 * Relative line for cards: "Changed X min ago".
 * Rules: > 60 min → hide (empty string). Uses same parsing as before.
 */
function getTimeAgo(lastUpdated) {
    const updatedAt = parseLastUpdated(lastUpdated);
    if (!updatedAt) return "";

    const diffMs = Date.now() - updatedAt.getTime();
    if (diffMs < 0) return "";

    const diffSeconds = Math.floor(diffMs / 1000);
    if (diffSeconds < 60) return "Changed just now";

    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes > 60) return "";

    return `Changed ${diffMinutes} min ago`;
}

/** True when the timer line should use warning color (> 30 min, still visible ≤ 60 min) */
function shouldWarnTimeAgo(lastUpdated) {
    const m = getMinutesSinceUpdate(lastUpdated);
    return m !== null && m > 30 && m <= 60;
}

/** ⚠️ Locked too long: not_available and last change was more than 30 minutes ago */
function shouldShowLockWarning(faculty) {
    if (faculty.status !== "not_available") return false;
    const m = getMinutesSinceUpdate(faculty.lastUpdated);
    return m !== null && m > 30;
}

function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
}

// ========== Activity log (last 5) ==========
function formatShortAgo(timestamp) {
    const s = Math.floor((Date.now() - timestamp) / 1000);
    if (s < 60) return "just now";
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} min ago`;
    const h = Math.floor(m / 60);
    return `${h} hr ago`;
}

function pushActivityEvent(displayName, isLocked) {
    activityLog.unshift({
        name: displayName || "Faculty",
        locked: isLocked,
        at: Date.now(),
    });
    activityLog = activityLog.slice(0, 5);
    renderActivityLog();
}

function renderActivityLog() {
    if (!activityLogList) return;
    if (activityLog.length === 0) {
        activityLogList.innerHTML =
            '<li class="activity-log-empty">Updates appear here when faculty status changes.</li>';
        return;
    }
    activityLogList.innerHTML = activityLog
        .map((e) => {
            const label = e.locked ? "Locked" : "Unlocked";
            return `<li>${escapeHtml(e.name)} → ${label} (${formatShortAgo(e.at)})</li>`;
        })
        .join("");
}

/** Called on the same interval as card timers so “2 min ago” in the log stays fresh */
function refreshActivityLogTimes() {
    if (activityLog.length > 0) renderActivityLog();
}

// ========== Single faculty card ==========
function renderFacultyCard(faculty, index) {
    const isAvailable = faculty.status === "available";
    const statusClass = isAvailable ? "available" : "not_available";
    const statusLabel = isAvailable ? "Available" : "Not Available";
    const timeAgoText = getTimeAgo(faculty.lastUpdated);
    const warnClass = shouldWarnTimeAgo(faculty.lastUpdated) ? " time-ago-warn" : "";
    const lockWarning = shouldShowLockWarning(faculty)
        ? `<div class="faculty-lock-warning" role="status">⚠️ Locked for too long</div>`
        : "";

    const timeAgoHtml = timeAgoText
        ? `<p class="faculty-time-ago${warnClass}">${escapeHtml(timeAgoText)}</p>`
        : "";

    return `
        <div class="faculty-card" data-index="${index}" data-name="${(faculty.name || "").toLowerCase()}">
            <h3 class="faculty-name">${escapeHtml(faculty.name || "—")}</h3>
            <p class="faculty-room">Room ${escapeHtml(faculty.room || "—")}</p>
            <div class="status-row">
                <span class="status-dot ${statusClass}"></span>
                <span class="status-text ${statusClass}">${statusLabel}</span>
            </div>
            <p class="faculty-updated">Last updated: ${escapeHtml(faculty.lastUpdated || "—")}</p>
            ${timeAgoHtml}
            ${lockWarning}
        </div>
    `;
}

// ========== Building grid (room + emoji) ==========
function renderBuildingGridHtml(filteredData) {
    const sorted = [...filteredData].sort((a, b) =>
        String(a.room || "").localeCompare(String(b.room || ""), undefined, { numeric: true })
    );
    return sorted
        .map((f) => {
            const isAvail = f.status === "available";
            const cls = isAvail ? "available" : "not_available";
            const emoji = isAvail ? "🟢" : "🔴";
            const room = escapeHtml(f.room || "—");
            const name = f.name ? `<span class="building-cell-name">${escapeHtml(f.name)}</span>` : "";
            return `<div class="building-cell ${cls}" title="${escapeHtml(f.name || room)}">
                <span class="building-cell-emoji" aria-hidden="true">${emoji}</span>
                <span>${room}</span>
                ${name}
            </div>`;
        })
        .join("");
}

// ========== View toggle (card vs building grid) ==========
function setViewToggleUI() {
    if (viewCardBtn && viewGridBtn) {
        viewCardBtn.classList.toggle("is-active", currentView === "cards");
        viewGridBtn.classList.toggle("is-active", currentView === "grid");
    }
}

function applyViewModeToGrids() {
    if (!facultyGrid || !buildingGrid) return;
    const filtered = filterFaculty(searchInput.value);
    const showGrids =
        hasReceivedFirstSnapshot && facultyData.length > 0 && filtered.length > 0;

    if (!showGrids) {
        facultyGrid.classList.add("hidden");
        buildingGrid.classList.add("hidden");
        return;
    }

    if (currentView === "cards") {
        facultyGrid.classList.remove("hidden");
        buildingGrid.classList.add("hidden");
    } else {
        facultyGrid.classList.add("hidden");
        buildingGrid.classList.remove("hidden");
    }
}

if (viewCardBtn && viewGridBtn) {
    viewCardBtn.addEventListener("click", () => {
        currentView = "cards";
        setViewToggleUI();
        applyViewModeToGrids();
        refreshFacultyCardTimeAgo();
    });
    viewGridBtn.addEventListener("click", () => {
        currentView = "grid";
        setViewToggleUI();
        applyViewModeToGrids();
    });
}

// ========== Main render ==========
function renderFacultyGrid(filteredData = filterFaculty(searchInput.value)) {
    if (!hasReceivedFirstSnapshot) {
        if (loadingPlaceholder) loadingPlaceholder.classList.remove("hidden");
        if (emptyCollectionMsg) emptyCollectionMsg.classList.add("hidden");
        if (noSearchMsg) noSearchMsg.classList.add("hidden");
        if (facultyGrid) facultyGrid.classList.add("hidden");
        if (buildingGrid) buildingGrid.classList.add("hidden");
        return;
    }

    // First successful snapshot: restore spinner markup after a prior error, then hide
    if (loadingPlaceholder) {
        if (!loadingPlaceholder.querySelector(".loading-spinner")) {
            loadingPlaceholder.innerHTML = DEFAULT_LOADING_INNER_HTML;
        }
        loadingPlaceholder.classList.add("hidden");
    }

    if (facultyData.length === 0) {
        if (emptyCollectionMsg) emptyCollectionMsg.classList.remove("hidden");
        if (noSearchMsg) noSearchMsg.classList.add("hidden");
        facultyGrid.innerHTML = "";
        buildingGrid.innerHTML = "";
        facultyGrid.classList.add("hidden");
        buildingGrid.classList.add("hidden");
        return;
    }

    if (emptyCollectionMsg) emptyCollectionMsg.classList.add("hidden");

    if (filteredData.length === 0) {
        if (noSearchMsg) noSearchMsg.classList.remove("hidden");
        facultyGrid.innerHTML = "";
        buildingGrid.innerHTML = "";
        facultyGrid.classList.add("hidden");
        buildingGrid.classList.add("hidden");
        return;
    }

    if (noSearchMsg) noSearchMsg.classList.add("hidden");

    const cardsHtml = filteredData
        .map((f, i) => {
            const originalIndex = facultyData.findIndex(
                (item) => item.name === f.name && item.room === f.room
            );
            return renderFacultyCard(f, originalIndex >= 0 ? originalIndex : i);
        })
        .join("");

    facultyGrid.innerHTML = cardsHtml;
    buildingGrid.innerHTML = renderBuildingGridHtml(filteredData);

    setViewToggleUI();
    applyViewModeToGrids();
    refreshFacultyCardTimeAgo();
}

/**
 * Updates “Changed X min ago” text without re-querying Firestore.
 * Applies yellow state (>30 min, ≤60 min) and removes line when >60 min.
 * Syncs “Locked for too long” warning from the same timestamps.
 */
function refreshFacultyCardTimeAgo() {
    if (!facultyGrid) return;

    facultyGrid.querySelectorAll(".faculty-card").forEach((card) => {
        const index = parseInt(card.dataset.index, 10);
        const faculty = facultyData[index];
        if (!faculty) return;

        const timeAgoText = getTimeAgo(faculty.lastUpdated);
        let timeAgoEl = card.querySelector(".faculty-time-ago");

        if (!timeAgoText) {
            if (timeAgoEl) timeAgoEl.remove();
        } else {
            if (!timeAgoEl) {
                timeAgoEl = document.createElement("p");
                timeAgoEl.className = "faculty-time-ago";
                const lockEl = card.querySelector(".faculty-lock-warning");
                if (lockEl) card.insertBefore(timeAgoEl, lockEl);
                else card.appendChild(timeAgoEl);
            }
            timeAgoEl.textContent = timeAgoText;
            timeAgoEl.classList.toggle("time-ago-warn", shouldWarnTimeAgo(faculty.lastUpdated));
        }

        let lockEl = card.querySelector(".faculty-lock-warning");
        const needLock = shouldShowLockWarning(faculty);
        if (needLock && !lockEl) {
            lockEl = document.createElement("div");
            lockEl.className = "faculty-lock-warning";
            lockEl.setAttribute("role", "status");
            lockEl.textContent = "⚠️ Locked for too long";
            card.appendChild(lockEl);
        } else if (!needLock && lockEl) {
            lockEl.remove();
        }
    });

    refreshActivityLogTimes();
}

function startTimeAgoUpdates() {
    if (timeAgoIntervalId) return;
    timeAgoIntervalId = window.setInterval(() => {
        refreshFacultyCardTimeAgo();
    }, 30000);
}

// ========== Analytics ==========
function updateStatistics() {
    const total = facultyData.length;
    const available = facultyData.filter((f) => f.status === "available").length;
    const unavailable = total - available;

    totalFacultyEl.textContent = total;
    availableFacultyEl.textContent = available;
    notAvailableFacultyEl.textContent = unavailable;

    if (availablePctEl && notAvailablePctEl) {
        if (total === 0) {
            availablePctEl.textContent = "";
            notAvailablePctEl.textContent = "";
        } else {
            const availPct = Math.round((available / total) * 100);
            const unavailPct = Math.round((unavailable / total) * 100);
            availablePctEl.textContent = ` (${availPct}%)`;
            notAvailablePctEl.textContent = ` (${unavailPct}%)`;
        }
    }
}

function filterFaculty(query) {
    const q = (query || "").trim().toLowerCase();
    if (!q) return facultyData;
    return facultyData.filter(
        (f) =>
            (f.name || "").toLowerCase().includes(q) ||
            (f.room || "").toLowerCase().includes(q)
    );
}

searchInput.addEventListener("input", () => {
    const filtered = filterFaculty(searchInput.value);
    renderFacultyGrid(filtered);
});

// ========== Auth ==========
function setupAuthListener() {
    firebase.auth().onAuthStateChanged((user) => {
        if (user) {
            adminSimulationPanel.classList.remove("hidden");
            if (adminLoginLink) adminLoginLink.classList.add("hidden");
            if (logoutBtn) logoutBtn.classList.remove("hidden");
        } else {
            adminSimulationPanel.classList.add("hidden");
            if (adminLoginLink) adminLoginLink.classList.remove("hidden");
            if (logoutBtn) logoutBtn.classList.add("hidden");
        }
        renderSimulationButtons();
    });
}

if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
        firebase.auth().signOut();
    });
}

// ========== Firestore: single onSnapshot (no extra fetches) ==========
function subscribeToFacultyUpdates() {
    facultyCollection.onSnapshot(
        (snapshot) => {
            const nextData = [];
            const nextIds = [];

            snapshot.forEach((doc) => {
                nextData.push({ id: doc.id, ...doc.data() });
                nextIds.push(doc.id);
            });

            nextData.sort((a, b) => (a.name || "").localeCompare(b.name || ""));

            // Activity log: only when status actually changes (skip first population)
            const nextStatusById = Object.fromEntries(nextData.map((f) => [f.id, f.status]));
            if (prevStatusById) {
                nextData.forEach((f) => {
                    const prevStatus = prevStatusById[f.id];
                    if (prevStatus !== undefined && prevStatus !== f.status) {
                        const isLocked = f.status === "not_available";
                        pushActivityEvent(f.name, isLocked);
                    }
                });
            }
            prevStatusById = nextStatusById;

            facultyData = nextData;
            facultyDocIds = nextIds;

            hasReceivedFirstSnapshot = true;
            updateStatistics();
            renderFacultyGrid(filterFaculty(searchInput.value));
            renderSimulationButtons();
        },
        (error) => {
            console.error("Firestore error:", error);
            if (!loadingPlaceholder) return;
            loadingPlaceholder.innerHTML = `
                <p class="text-red-400" style="margin:0 0 0.5rem;">Failed to load data. Check Firebase config and console.</p>
                <p class="text-sm" style="color:#94a3b8;margin:0;">${escapeHtml(error.message)}</p>
            `;
            loadingPlaceholder.classList.remove("hidden");
        }
    );
}

async function toggleFacultyStatus(index) {
    const docId = facultyDocIds[index];
    if (!docId) return;

    const faculty = facultyData[index];
    const newStatus = faculty.status === "available" ? "not_available" : "available";

    const now = new Date();
    const lastUpdated = now.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
    });

    try {
        await facultyCollection.doc(docId).update({
            status: newStatus,
            lastUpdated: lastUpdated,
        });
    } catch (err) {
        console.error("Update failed:", err);
        alert("Failed to update. Check Firebase permissions.");
    }
}

function renderSimulationButtons() {
    if (!simulationButtons) return;
    const user = firebase.auth().currentUser;
    if (!user) {
        simulationButtons.innerHTML = "";
        return;
    }
    if (facultyData.length === 0) {
        simulationButtons.innerHTML =
            '<span class="simulation-empty">No faculty loaded. Add data to Firestore first.</span>';
        return;
    }

    simulationButtons.innerHTML = facultyData
        .map((f, i) => {
            const isAvail = f.status === "available";
            const btnClass = isAvail ? "sim-btn-unavailable" : "sim-btn-available";
            const label = isAvail ? "Set Not Available" : "Set Available";
            return `<button type="button" class="sim-btn ${btnClass}" data-index="${i}" title="Toggle ${escapeHtml(f.name)}">${escapeHtml(f.name)}: ${label}</button>`;
        })
        .join("");

    simulationButtons.querySelectorAll(".sim-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            toggleFacultyStatus(parseInt(btn.dataset.index, 10));
        });
    });
}

function init() {
    setupAuthListener();
    subscribeToFacultyUpdates();
    startTimeAgoUpdates();
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
} else {
    init();
}
