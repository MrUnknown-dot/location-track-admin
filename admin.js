import {
    collection,
    deleteDoc,
    doc,
    onSnapshot,
    orderBy,
    query,
    writeBatch
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import {
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

const ADMIN_EMAIL = 'admin@location-f4b7a.firebaseapp.com';

const loginScreen = document.getElementById('loginScreen');
const adminDashboard = document.getElementById('adminDashboard');
const tableView = document.getElementById('tableView');
const mapView = document.getElementById('mapView');
const loginForm = document.getElementById('loginForm');
const loginError = document.getElementById('loginError');
const logoutBtn = document.getElementById('logoutBtn');
const refreshBtn = document.getElementById('refreshBtn');
const exportBtn = document.getElementById('exportBtn');
const searchInput = document.getElementById('searchInput');
const permissionFilter = document.getElementById('permissionFilter');
const trackingFilter = document.getElementById('trackingFilter');
const sortFilter = document.getElementById('sortFilter');
const usersTableBody = document.getElementById('usersTableBody');
const prevPage = document.getElementById('prevPage');
const nextPage = document.getElementById('nextPage');
const pageInfo = document.getElementById('pageInfo');
const userModal = document.getElementById('userModal');
const detailMapElement = document.getElementById('detailMap');
const deleteUserBtn = document.getElementById('deleteUserBtn');
const navItems = document.querySelectorAll('.nav-item');

let currentUser = null;
let usersData = [];
let filteredUsers = [];
let selectedUser = null;
let usersUnsubscribe = null;
let mapInstance = null;
let detailMapInstance = null;

const uiState = {
    search: '',
    permission: 'all',
    tracking: 'all',
    sort: 'createdAt-desc'
};

document.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    checkAuthState();
});

function setupEventListeners() {
    loginForm.addEventListener('submit', handleLogin);
    logoutBtn.addEventListener('click', handleLogout);
    refreshBtn.addEventListener('click', startUsersListener);
    exportBtn.addEventListener('click', exportToCSV);
    searchInput.addEventListener('input', handleFiltersChange);
    permissionFilter.addEventListener('change', handleFiltersChange);
    trackingFilter.addEventListener('change', handleFiltersChange);
    sortFilter.addEventListener('change', handleFiltersChange);
    prevPage.addEventListener('click', () => {});
    nextPage.addEventListener('click', () => {});
    deleteUserBtn.addEventListener('click', deleteSelectedUser);

    navItems.forEach((item) => {
        item.addEventListener('click', (event) => {
            event.preventDefault();
            switchNav(item.dataset.view);
        });
    });
}

function checkAuthState() {
    onAuthStateChanged(window.auth, async (user) => {
        if (!user) {
            stopUsersListener();
            showLoginScreen();
            return;
        }

        if (user.email !== ADMIN_EMAIL) {
            await signOut(window.auth);
            stopUsersListener();
            showLoginScreen('Access denied. Admin privileges required.');
            return;
        }

        currentUser = user;
        showAdminDashboard();
        startUsersListener();
    });
}

async function handleLogin(event) {
    event.preventDefault();

    const email = document.getElementById('adminEmail').value.trim();
    const password = document.getElementById('adminPassword').value.trim();

    if (email !== ADMIN_EMAIL) {
        loginError.textContent = 'Use the admin email configured in Firebase Auth.';
        return;
    }

    try {
        loginError.textContent = '';
        await signInWithEmailAndPassword(window.auth, email, password);
    } catch (error) {
        console.error('Login error:', error);
        loginError.textContent = 'Invalid email or password.';
    }
}

async function handleLogout() {
    try {
        await signOut(window.auth);
        stopUsersListener();
        showLoginScreen();
    } catch (error) {
        console.error('Logout error:', error);
    }
}

function showLoginScreen(errorMessage = '') {
    stopUsersListener();
    loginScreen.classList.remove('hidden');
    adminDashboard.classList.add('hidden');
    tableView.classList.remove('hidden');
    mapView.classList.add('hidden');
    destroyMap();
    destroyDetailMap();
    loginError.textContent = errorMessage;
}

function showAdminDashboard() {
    loginScreen.classList.add('hidden');
    adminDashboard.classList.remove('hidden');
    showTableView();
}

function handleFiltersChange() {
    uiState.search = searchInput.value.trim().toLowerCase();
    uiState.permission = permissionFilter.value;
    uiState.tracking = trackingFilter.value;
    uiState.sort = sortFilter.value;
    applyFiltersAndRender();
}

function startUsersListener() {
    stopUsersListener();

    const usersQuery = query(collection(window.db, 'users'), orderBy('createdAt', 'desc'));

    usersUnsubscribe = onSnapshot(
        usersQuery,
        (snapshot) => {
            usersData = snapshot.docs.map((snapshotDoc) => ({
                id: snapshotDoc.id,
                ...snapshotDoc.data()
            }));

            applyFiltersAndRender();
        },
        (error) => {
            console.error('Error loading users:', error);
            usersTableBody.innerHTML = '<tr><td colspan="7" class="loading-row">Error loading users</td></tr>';
        }
    );
}

function stopUsersListener() {
    if (usersUnsubscribe) {
        usersUnsubscribe();
        usersUnsubscribe = null;
    }
}

function applyFiltersAndRender() {
    filteredUsers = usersData.filter((user) => {
        const matchesSearch =
            (user.uniqueUsername || '').toLowerCase().includes(uiState.search) ||
            (user.city || '').toLowerCase().includes(uiState.search) ||
            (user.country || '').toLowerCase().includes(uiState.search);

        const matchesPermission =
            uiState.permission === 'all' ||
            (uiState.permission === 'granted' && user.locationPermissionGranted) ||
            (uiState.permission === 'not-granted' && !user.locationPermissionGranted);

        const matchesTracking =
            uiState.tracking === 'all' ||
            (uiState.tracking === 'enabled' && user.liveTrackingEnabled) ||
            (uiState.tracking === 'disabled' && !user.liveTrackingEnabled);

        return matchesSearch && matchesPermission && matchesTracking;
    });

    sortFilteredUsers();
    updateStats();
    renderUsersTable();

    if (!mapView.classList.contains('hidden')) {
        renderMapView();
    }
}

function sortFilteredUsers() {
    const [field, order] = uiState.sort.split('-');

    filteredUsers.sort((a, b) => {
        let aValue = a[field];
        let bValue = b[field];

        if (field === 'createdAt' || field === 'updatedAt') {
            aValue = aValue ? new Date(aValue).getTime() : 0;
            bValue = bValue ? new Date(bValue).getTime() : 0;
        }

        if (aValue === bValue) {
            return 0;
        }

        const result = aValue > bValue ? 1 : -1;
        return order === 'asc' ? result : -result;
    });
}

function updateStats() {
    document.getElementById('totalUsers').textContent = String(usersData.length);
    document.getElementById('locationEnabled').textContent = String(
        usersData.filter((user) => user.locationPermissionGranted).length
    );
    document.getElementById('liveTracking').textContent = String(
        usersData.filter((user) => user.liveTrackingEnabled).length
    );

    const today = new Date().toDateString();
    const activeToday = usersData.filter((user) => {
        if (!user.updatedAt) {
            return false;
        }

        return new Date(user.updatedAt).toDateString() === today;
    }).length;

    document.getElementById('activeToday').textContent = String(activeToday);
    prevPage.disabled = true;
    nextPage.disabled = true;
    pageInfo.textContent = 'Page 1 of 1';
}

function renderUsersTable() {
    if (!filteredUsers.length) {
        usersTableBody.innerHTML = '<tr><td colspan="7" class="loading-row">No users found</td></tr>';
        return;
    }

    usersTableBody.innerHTML = filteredUsers
        .map((user) => `
            <tr>
                <td><strong>${escapeHtml(user.uniqueUsername || 'N/A')}</strong></td>
                <td>${formatDate(user.createdAt)}</td>
                <td>
                    <span class="badge ${user.locationPermissionGranted ? 'success' : 'warning'}">
                        ${user.locationPermissionGranted ? 'Granted' : 'Not Granted'}
                    </span>
                </td>
                <td>
                    <span class="badge ${user.liveTrackingEnabled ? 'success' : ''}">
                        ${user.liveTrackingEnabled ? 'Active' : 'Off'}
                    </span>
                </td>
                <td>${escapeHtml(user.city || 'N/A')}${user.country ? ', ' + escapeHtml(user.country) : ''}</td>
                <td>${formatDate(user.updatedAt)}</td>
                <td>
                    <div class="action-btns">
                        <button class="action-btn view" onclick="viewUser('${user.id}')">View</button>
                        <button class="action-btn delete" onclick="confirmDelete('${user.id}')">Delete</button>
                    </div>
                </td>
            </tr>
        `)
        .join('');
}

window.viewUser = function(userId) {
    const user = usersData.find((item) => item.id === userId);
    if (!user) {
        return;
    }

    selectedUser = user;

    document.getElementById('userDetails').innerHTML = `
        <div class="detail-row">
            <span class="detail-label">Username:</span>
            <span class="detail-value">${escapeHtml(user.uniqueUsername || 'N/A')}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Session ID:</span>
            <span class="detail-value">${escapeHtml(user.sessionId || 'N/A')}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Created:</span>
            <span class="detail-value">${formatDate(user.createdAt)}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Last Updated:</span>
            <span class="detail-value">${formatDate(user.updatedAt)}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Location Permission:</span>
            <span class="detail-value">
                <span class="badge ${user.locationPermissionGranted ? 'success' : 'warning'}">
                    ${user.locationPermissionGranted ? 'Granted' : 'Not Granted'}
                </span>
            </span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Live Tracking:</span>
            <span class="detail-value">
                <span class="badge ${user.liveTrackingEnabled ? 'success' : ''}">
                    ${user.liveTrackingEnabled ? 'Active' : 'Off'}
                </span>
            </span>
        </div>
        ${user.locationPermissionGranted ? `
            <div class="detail-row">
                <span class="detail-label">Location:</span>
                <span class="detail-value">
                    Lat: ${user.latitude?.toFixed(6) ?? 'N/A'}<br>
                    Lon: ${user.longitude?.toFixed(6) ?? 'N/A'}<br>
                    Accuracy: ${user.accuracy ?? 'N/A'} meters
                </span>
            </div>
            <div class="detail-row">
                <span class="detail-label">Address:</span>
                <span class="detail-value">
                    ${escapeHtml(user.city || 'N/A')}, ${escapeHtml(user.region || 'N/A')}, ${escapeHtml(user.country || 'N/A')}
                </span>
            </div>
        ` : ''}
        <div class="detail-row">
            <span class="detail-label">Device:</span>
            <span class="detail-value">
                Platform: ${escapeHtml(user.platform || 'N/A')}<br>
                Browser: ${escapeHtml((user.userAgent || '').substring(0, 50))}...
            </span>
        </div>
        <div class="detail-row">
            <span class="detail-label">System:</span>
            <span class="detail-value">
                Language: ${escapeHtml(user.language || 'N/A')}<br>
                Timezone: ${escapeHtml(user.timezone || 'N/A')}<br>
                Screen: ${escapeHtml(`${user.screenWidth || 'N/A'}x${user.screenHeight || 'N/A'}`)}
            </span>
        </div>
    `;

    userModal.classList.remove('hidden');
    renderDetailMap(user);
};

window.confirmDelete = function(userId) {
    if (confirm('Are you sure you want to delete this user? This action cannot be undone.')) {
        deleteUser(userId);
    }
};

async function deleteUser(userId) {
    try {
        const user = usersData.find((item) => item.id === userId);
        const batch = writeBatch(window.db);
        batch.delete(doc(window.db, 'users', userId));
        if (user?.uniqueUsername) {
            batch.delete(doc(window.db, 'usernameIndex', user.uniqueUsername));
        }
        await batch.commit();
        if (selectedUser && selectedUser.id === userId) {
            selectedUser = null;
            closeUserModal();
        }
    } catch (error) {
        console.error('Error deleting user:', error);
        alert('Error deleting user');
    }
}

function deleteSelectedUser() {
    if (selectedUser) {
        deleteUser(selectedUser.id);
    }
}

window.closeUserModal = function() {
    userModal.classList.add('hidden');
    selectedUser = null;
    destroyDetailMap();
};

function exportToCSV() {
    const headers = [
        'Username',
        'Session ID',
        'Created At',
        'Updated At',
        'Location Permission',
        'Live Tracking',
        'Latitude',
        'Longitude',
        'Accuracy',
        'City',
        'Region',
        'Country',
        'Platform',
        'Language',
        'Timezone',
        'Screen Width',
        'Screen Height'
    ];

    const csvData = filteredUsers.map((user) => [
        user.uniqueUsername || '',
        user.sessionId || '',
        user.createdAt || '',
        user.updatedAt || '',
        user.locationPermissionGranted ? 'Yes' : 'No',
        user.liveTrackingEnabled ? 'Yes' : 'No',
        user.latitude ?? '',
        user.longitude ?? '',
        user.accuracy ?? '',
        user.city || '',
        user.region || '',
        user.country || '',
        user.platform || '',
        user.language || '',
        user.timezone || '',
        user.screenWidth || '',
        user.screenHeight || ''
    ]);

    const csv = [
        headers.join(','),
        ...csvData.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `users_export_${new Date().toISOString()}.csv`;
    anchor.click();
    window.URL.revokeObjectURL(url);
}

function switchNav(view) {
    navItems.forEach((item) => {
        item.classList.toggle('active', item.dataset.view === view);
    });

    document.getElementById('pageTitle').textContent = view.charAt(0).toUpperCase() + view.slice(1);

    if (view === 'map') {
        showMapView();
        return;
    }

    showTableView();
}

function showMapView() {
    tableView.classList.add('hidden');
    mapView.classList.remove('hidden');
    renderMapView();
}

function showTableView() {
    tableView.classList.remove('hidden');
    mapView.classList.add('hidden');
    destroyMap();
}

function renderMapView() {
    if (!window.L) {
        return;
    }

    destroyMap();
    mapInstance = L.map('userMap').setView([20, 0], 2);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
    }).addTo(mapInstance);

    const bounds = [];

    filteredUsers.forEach((user) => {
        if (user.latitude === null || user.latitude === undefined || user.longitude === null || user.longitude === undefined) {
            return;
        }

        const coords = [user.latitude, user.longitude];
        bounds.push(coords);

        L.marker(coords)
            .addTo(mapInstance)
            .bindPopup(`
                <b>${escapeHtml(user.uniqueUsername || 'User')}</b><br>
                ${escapeHtml(user.city || '')} ${user.country ? escapeHtml(user.country) : ''}<br>
                Last updated: ${formatDate(user.updatedAt)}
            `);
    });

    if (bounds.length > 0) {
        mapInstance.fitBounds(bounds, { padding: [24, 24] });
    }

    setTimeout(() => {
        mapInstance?.invalidateSize();
    }, 100);
}

function destroyMap() {
    if (mapInstance) {
        mapInstance.remove();
        mapInstance = null;
    }

    const mapElement = document.getElementById('userMap');
    if (mapElement) {
        mapElement.innerHTML = '';
    }
}

function renderDetailMap(user) {
    if (!window.L || !detailMapElement) {
        return;
    }

    destroyDetailMap();

    if (
        user.latitude === null || user.latitude === undefined ||
        user.longitude === null || user.longitude === undefined
    ) {
        detailMapElement.innerHTML = '<p class="loading-row">No location available</p>';
        return;
    }

    detailMapInstance = L.map('detailMap').setView([user.latitude, user.longitude], 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
    }).addTo(detailMapInstance);

    L.marker([user.latitude, user.longitude]).addTo(detailMapInstance);

    setTimeout(() => {
        detailMapInstance?.invalidateSize();
    }, 100);
}

function destroyDetailMap() {
    if (detailMapInstance) {
        detailMapInstance.remove();
        detailMapInstance = null;
    }

    if (detailMapElement) {
        detailMapElement.innerHTML = '';
    }
}

function formatDate(dateString) {
    if (!dateString) return 'N/A';

    try {
        const date = dateString?.toDate ? dateString.toDate() : new Date(dateString);
        return date.toLocaleString();
    } catch {
        return 'Invalid Date';
    }
}

function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}
