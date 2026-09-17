/**
 * BluWav CRM — Shared Sidebar Component
 * Include this script on any page to get the identical sidebar.
 * Usage: <div id="sidebar-mount"></div><script src="sidebar.js"></script>
 */
(function() {
  const BASE = 'https://www.bluwavcrm.com/';
  const CURRENT = window.location.href;

  function isActive(href) {
    return CURRENT.includes(href) ? ' active' : '';
  }

  const SIDEBAR_HTML = `
<aside class="sidebar" id="sidebar">
  <div class="sidebar-logo">
    <a class="logo" href="${BASE}enhanced-crm-dashboard.html" style="text-decoration:none;">
      <span class="logo-wm"><span class="blu">Blu</span><span class="wav">Wav</span></span>
      <span class="logo-sub">One Platform. Better Business.</span>
    </a>
    <button class="collapse-btn" onclick="toggleSidebar()">☰</button>
  </div>
  <nav class="sidebar-nav" aria-label="Main navigation" role="navigation">
    <div class="ns">Operations</div>
    <a class="ni${isActive('enhanced-crm-dashboard')}" href="${BASE}enhanced-crm-dashboard.html"><span class="ni-icon">📊</span><span class="nav-text">Dashboard</span></a>
    <a class="ni${isActive('contacts')}" href="${BASE}enhanced-crm-dashboard.html"><span class="ni-icon">👥</span><span class="nav-text">Customers</span><span class="nb" id="navCustomersBadge">—</span></a>
    <a class="ni${isActive('deals')}" href="${BASE}enhanced-crm-dashboard.html"><span class="ni-icon">💼</span><span class="nav-text">Opportunities</span><span class="nb" id="navOpportunitiesBadge">—</span></a>
    <a class="ni" href="${BASE}enhanced-crm-dashboard.html"><span class="ni-icon">✅</span><span class="nav-text">Tasks</span></a>
    <a class="ni" href="${BASE}enhanced-crm-dashboard.html"><span class="ni-icon">📅</span><span class="nav-text">Calendar</span></a>
    <div class="ns">Growth</div>
    <a class="ni ni-locked" aria-disabled="true" role="button" tabindex="0">
      <span class="ni-icon">📡</span>
      <span class="nav-text">Communications</span>
      <span class="ni-lock-badge">🔒 Soon</span>
    </a>
    <div class="ns">Performance</div>
    <a class="ni${isActive('agent-dashboard')}" href="${BASE}agent-dashboard.html" style="text-decoration:none;">
      <span class="ni-icon">🏆</span><span class="nav-text">Agent Dashboard</span>
    </a>
    <a class="ni${isActive('commission-calculator')}" href="${BASE}commission-calculator.html" style="text-decoration:none;">
      <span class="ni-icon">💰</span><span class="nav-text" style="color:var(--gold,#C9A84C);">Commission Calc</span>
    </a>
    <a class="ni${isActive('agent-onboarding')}" href="${BASE}agent-onboarding.html" style="text-decoration:none;">
      <span class="ni-icon">🚀</span><span class="nav-text">Onboarding</span>
    </a>
    <div class="ns">Insights</div>
    <a class="ni${isActive('reports')}" href="${BASE}enhanced-crm-dashboard.html"><span class="ni-icon">📈</span><span class="nav-text">Business Insights</span></a>
    <div class="ns">Workspace</div>
    <a class="ni${isActive('settings')}" href="${BASE}enhanced-crm-dashboard.html"><span class="ni-icon">⚙️</span><span class="nav-text">Settings</span></a>
    <div class="ns" id="adminNav" style="display:none;">Admin</div>
    <a class="ni" href="${BASE}superadmin.html" id="adminLink" style="display:none;"><span class="ni-icon">🛡</span><span class="nav-text">Super Admin</span></a>
  </nav>
  <div class="sb-bottom">
    <div class="user-card">
      <div class="avatar" id="sidebarAvatar">—</div>
      <div class="user-info">
        <div class="user-name" id="sidebarName">Loading...</div>
        <div class="user-role-txt" id="sidebarRole">—</div>
      </div>
    </div>
    <button onclick="bwSignOut()" style="width:100%;margin-top:8px;padding:8px;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.15);border-radius:8px;color:#ef4444;font-size:12px;font-weight:600;cursor:pointer;font-family:inherit;">🚪 Sign Out</button>
  </div>
</aside>`;

  // Inject sidebar
  const mount = document.getElementById('sidebar-mount');
  if (mount) {
    mount.outerHTML = SIDEBAR_HTML;
  } else {
    document.body.insertAdjacentHTML('afterbegin', SIDEBAR_HTML);
  }

  // Shared functions
  window.toggleSidebar = function() {
    const s = document.getElementById('sidebar');
    const m = document.getElementById('mainContent');
    if (s) s.classList.toggle('collapsed');
    if (m) m.classList.toggle('expanded');
  };

  window.bwSignOut = async function() {
    try {
      if (window.db && window.db.auth) {
        sessionStorage.removeItem('bw_gate_ok');
        await window.db.auth.signOut();
      }
    } catch(e) {}
    window.location.href = BASE + 'login.html';
  };

  // Load user info from Supabase if available
  document.addEventListener('DOMContentLoaded', async function() {
    try {
      if (!window.db) return;
      const { data: { session } } = await window.db.auth.getSession();
      if (!session) { window.location.href = BASE + 'login.html'; return; }
      const user = session.user;
      const { data: profile } = await window.db.from('profiles').select('full_name,role').eq('id', user.id).single();
      const name = profile?.full_name || user.email?.split('@')[0] || 'User';
      const role = profile?.role || 'salesperson';
      const ini = n => (n||'?').split(' ').map(x=>x[0]).join('').toUpperCase().slice(0,2);
      const avatarEl = document.getElementById('sidebarAvatar');
      const nameEl = document.getElementById('sidebarName');
      const roleEl = document.getElementById('sidebarRole');
      if (avatarEl) avatarEl.textContent = ini(name);
      if (nameEl) nameEl.textContent = name;
      if (roleEl) roleEl.textContent = role.charAt(0).toUpperCase() + role.slice(1);
      // Show admin link for managers
      if (role === 'manager' || role === 'admin') {
        const adminNav = document.getElementById('adminNav');
        const adminLink = document.getElementById('adminLink');
        if (adminNav) adminNav.style.display = 'block';
        if (adminLink) adminLink.style.display = 'flex';
      }
    } catch(e) { console.warn('Sidebar auth:', e.message); }
  });

})();
