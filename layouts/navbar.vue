<template>
  <div class="vnav-root" :class="{ 'is-collapsed': collapsed, 'is-overlay': overlay, 'is-moving': moving }">
    <aside class="vnav" :style="{ width: railWidth }">
      <div class="vnav-header">
        <img src="~/assets/img/klivebot-156.png" class="vnav-logo" alt="logo" />
        <span v-if="!collapsed" class="vnav-brand">KLIVES</span>
        <button
          class="vnav-toggle"
          data-testid="nav-toggle"
          type="button"
          @click="toggleCollapsed"
          :title="collapsed ? 'Expand' : 'Collapse'"
          :aria-label="collapsed ? 'Expand navigation' : 'Collapse navigation'"
          :aria-expanded="!collapsed"
        >
          <span>{{ collapsed ? '›' : '‹' }}</span>
        </button>
      </div>

      <nav class="vnav-body">
        <template v-for="(group, gi) in visibleGroups" :key="gi">
          <div class="vnav-group">
            <div v-if="!collapsed" class="vnav-group-label" @click="toggleGroup(group.id)">
              <span>{{ group.label }}</span>
              <span class="vnav-caret">{{ openGroups[group.id] === false ? '+' : '−' }}</span>
            </div>
            <div v-if="collapsed" class="vnav-group-divider"></div>
            <ul v-show="collapsed || openGroups[group.id] !== false" class="vnav-list">
              <li v-for="item in group.items" :key="item.to">
                <NuxtLink :to="item.to" class="vnav-item" active-class="vnav-item-active" :title="item.label">
                  <span class="vnav-icon">{{ item.icon }}</span>
                  <span v-if="!collapsed" class="vnav-label">{{ item.label }}</span>
                </NuxtLink>
              </li>
            </ul>
          </div>
        </template>
      </nav>

      <div class="vnav-footer">
        <NuxtLink to="/account" class="vnav-user" active-class="vnav-user-active" :title="accountTitle" data-testid="nav-account">
          <span class="km-avatar" :class="{ owner: isOwner }" :style="{ '--hue': avatarHue(profileId), '--size': '30px' }">{{ initials(username) }}</span>
          <span v-if="!collapsed" class="vnav-user-text">
            <span class="vnav-user-name">{{ username || 'Signed in' }}</span>
            <span class="vnav-user-role">
              <span v-if="profileLoaded" class="km-rank" :class="`r${rankInfo.value}`">{{ isOwner ? 'Owner' : rankInfo.name }}</span>
              <span v-if="profileLoaded && !isOwner" class="vnav-user-perms">{{ permissionSummary }}</span>
            </span>
          </span>
        </NuxtLink>
        <button class="vnav-logout" type="button" @click="logOut" title="Sign out" data-testid="nav-signout">
          <span class="vnav-icon">⏻</span>
          <span v-if="!collapsed" class="vnav-label">Sign out</span>
        </button>
      </div>
    </aside>

    <!-- On phones the collapsed rail stays on screen, so content starts beside it; only the
         expanded menu overlays the page. -->
    <main class="vnav-main" :style="{ marginLeft: overlay ? '56px' : railWidth }">
      <slot />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { SignOut } from '~/scripts/APIInterface';
import { resolvePageAccess, satisfiesRule } from '~/scripts/pageAccess';
import { avatarHue, initials, rankMeta } from '~/scripts/profileFormat';

// Which items show is decided by scripts/pageAccess.ts — the same table that guards the pages,
// so the nav never offers a page that would say "no access".
const NAV_GROUPS = [
  {
    id: 'main',
    label: 'Main',
    items: [
      { to: '/dashboard', label: 'Home', icon: '⌂' },
    ],
  },
  {
    id: 'intel',
    label: 'Intel',
    items: [
      { to: '/omniscience', label: 'Omniscience', icon: '◎' },
      { to: '/omnidefence', label: 'OmniDefence', icon: '⛨' },
      { to: '/tripwires', label: 'Tripwires', icon: '⚡' },
    ],
  },
  {
    id: 'schemes',
    label: 'Schemes',
    items: [
      { to: '/schemes', label: 'All Schemes', icon: '※' },
      { to: '/omnitrader', label: 'OmniTrader', icon: '↗' },
      { to: '/schemery/cs2arbitragebot', label: 'CS2 Arbitrage', icon: '◆' },
      { to: '/schemery/memescraper', label: 'Meme Scraper', icon: '☺' },
      { to: '/schemery/omnigram', label: 'OmniGram', icon: '◐' },
      { to: '/schemery/omnitumblr', label: 'OmniTumblr', icon: '◑' },
      { to: '/schemery/omnitube', label: 'OmniTube', icon: '▶' },
      { to: '/schemery/omniblox', label: 'OmniBlox', icon: '▣' },
    ],
  },
  {
    id: 'klive',
    label: 'Klive Suite',
    items: [
      { to: '/klivecloud', label: 'KliveCloud', icon: '☁' },
      { to: '/klivetech', label: 'KliveTech', icon: '⚙' },
      { to: '/klivechat', label: 'KliveChat', icon: '✉' },
      { to: '/klivemail', label: 'KliveMail', icon: '@' },
      { to: '/kliveagent', label: 'KliveAgent', icon: '◈' },
      { to: '/demiurge', label: 'Demiurge', icon: '⛓' },
      { to: '/klivegames', label: 'KliveGames', icon: '⛏' },
      { to: '/klivelink', label: 'KliveLink', icon: '⌁' },
      { to: '/klivetools', label: 'KliveTools', icon: '⚒' },
      { to: '/stratum', label: 'Stratum', icon: '▲' },
    ],
  },
  {
    id: 'ops',
    label: 'Ops',
    items: [
      { to: '/botSchedule', label: 'Schedule', icon: '◷' },
      { to: '/admin', label: 'Admin', icon: '★' },
      { to: '/administration/server-health', label: 'Server health', icon: '▥' },
      { to: '/klivellm', label: 'KliveLLM', icon: '⌬' },
      { to: '/administration/profiles', label: 'Profiles', icon: '◉' },
      { to: '/administration/api-telemetry', label: 'API telemetry', icon: '⌇' },
    ],
  },
];

interface NavItem {
  to: string;
  label: string;
  icon: string;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

const collapsed = ref(false);
const overlay = ref(false);
// The rail only slides once somebody moves it: on load it takes its size at once.
const moving = ref(false);
const openGroups = ref<Record<string, boolean>>({});
const current = useCurrentProfile();
const { username, isOwner, ensureLoaded, can } = current;

const profileLoaded = computed(() => current.profile.value != null);
const profileId = computed(() => String(current.profile.value?.userId ?? current.profile.value?.UserID ?? username.value));
const rankInfo = computed(() => rankMeta(current.rank.value));
const permissionSummary = computed(() => {
  if (current.suspended.value) return 'suspended';
  const count = current.grantedPermissions.value.size;
  return `${count} permission${count === 1 ? '' : 's'}${current.readOnly.value ? ' · read-only' : ''}`;
});
const accountTitle = computed(() => profileLoaded.value
  ? `${username.value} — ${isOwner.value ? 'Owner' : `${rankInfo.value.name} · ${permissionSummary.value}`}. Open your account.`
  : 'Your account');

const railWidth = computed(() => collapsed.value ? '56px' : '220px');
// Until the profile is known only pages anyone signed in can open are listed; the rest appear
// once it loads (and change live with access).
const visibleGroups = computed(() => (NAV_GROUPS as NavGroup[])
  .map(group => ({
    ...group,
    items: group.items.filter(item => {
      const { rule } = resolvePageAccess(item.to);
      if (rule.kind === 'public' || rule.kind === 'signed-in') return true;
      return profileLoaded.value && satisfiesRule(rule, can, true);
    }),
  }))
  .filter(group => group.items.length > 0));

const applyResponsive = () => {
  if (!import.meta.client) return;
  const narrow = window.innerWidth < 768;
  overlay.value = narrow;
  if (narrow) collapsed.value = true;
};

const onResize = () => { moving.value = true; applyResponsive(); };

const toggleCollapsed = () => {
  moving.value = true;
  collapsed.value = !collapsed.value;
  if (import.meta.client) {
    window.localStorage.setItem('vnavCollapsed', collapsed.value ? '1' : '0');
  }
};

const toggleGroup = (id: string) => {
  openGroups.value = {
    ...openGroups.value,
    [id]: openGroups.value[id] === false,
  };
};

const logOut = () => {
  // Ends this session on the server too, then reloads to the login page.
  SignOut(null, { serverLogout: true });
};

onMounted(() => {
  const stored = window.localStorage.getItem('vnavCollapsed');
  if (stored !== null) collapsed.value = stored === '1';
  window.addEventListener('resize', onResize);
  applyResponsive();
  void ensureLoaded();
});

onBeforeUnmount(() => {
  if (import.meta.client) window.removeEventListener('resize', onResize);
});
</script>

<style scoped lang="scss">
@use '~/assets/scss/colors' as c;

.vnav-root {
  min-height: 100vh;
  background: c.$main;
  color: c.$gray;
}

.vnav {
  position: fixed;
  top: 0;
  left: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  background: c.$mainDarker;
  border-right: 1px solid rgba(255, 255, 255, 0.06);
  z-index: 1000;
  overflow: hidden;
}

.vnav-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
}
.vnav-logo {
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  border-radius: 4px;
}
.vnav-brand {
  font-weight: 600;
  letter-spacing: 1.5px;
  font-size: 13px;
  color: c.$white;
  flex: 1;
}
.vnav-toggle {
  background: transparent;
  color: c.$gray;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 4px;
  width: 26px;
  height: 26px;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
  padding: 0;
  transition: background 120ms, color 120ms;
}
.vnav-toggle:hover {
  background: rgba(255, 255, 255, 0.04);
  color: c.$white;
}

.vnav-body {
  flex: 1;
  overflow-y: auto;
  padding: 10px 0;
}
.vnav-body::-webkit-scrollbar { width: 6px; }
.vnav-body::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.06);
  border-radius: 3px;
}

.vnav-group { margin-bottom: 6px; }
.vnav-group-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px 4px;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 1.2px;
  color: rgba(150, 150, 150, 0.55);
  cursor: pointer;
  user-select: none;
}
.vnav-group-label:hover { color: c.$gray; }
.vnav-caret { font-size: 12px; }
.vnav-group-divider {
  height: 1px;
  background: rgba(255, 255, 255, 0.05);
  margin: 6px 12px;
}

.vnav-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.vnav-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 16px;
  margin: 1px 8px;
  border-radius: 4px;
  color: c.$gray;
  text-decoration: none;
  white-space: nowrap;
  font-size: 13px;
  transition: background 120ms, color 120ms;
}
.vnav-item:hover {
  background: rgba(255, 255, 255, 0.04);
  color: c.$white;
}
.vnav-item-active {
  background: rgba(c.$secondary, 0.14);
  color: c.$teritary;
}
.vnav-icon {
  display: inline-flex;
  width: 18px;
  justify-content: center;
  font-size: 14px;
  opacity: 0.8;
}
.vnav-item-active .vnav-icon { opacity: 1; }
.vnav-label { flex: 1; }

.is-collapsed .vnav-item {
  justify-content: center;
  padding: 10px 0;
  margin: 1px 6px;
}
.is-collapsed .vnav-header { justify-content: center; padding: 12px 6px; }
.is-collapsed .vnav-toggle {
  position: absolute;
  top: 14px;
  right: -13px;
  background: c.$mainDarker;
}

.vnav-footer {
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.vnav-user {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 6px;
  margin: 0 -6px;
  border-radius: 6px;
  text-decoration: none;
  transition: background 120ms;
}
.vnav-user:hover { background: rgba(255, 255, 255, 0.04); }
.vnav-user-active { background: rgba(c.$secondary, 0.12); }
.is-collapsed .vnav-user { justify-content: center; margin: 0; }
.vnav-user-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.vnav-user-name {
  font-size: 12px;
  color: c.$white;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.vnav-user-role {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.vnav-user-role .km-rank { height: 17px; font-size: 9.5px; padding: 0 6px; }
.vnav-user-perms {
  font-size: 10.5px;
  color: rgba(150, 150, 150, 0.75);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vnav-logout {
  display: flex;
  align-items: center;
  gap: 10px;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 4px;
  color: c.$gray;
  padding: 7px 10px;
  cursor: pointer;
  font-family: inherit;
  font-size: 12px;
  justify-content: center;
  transition: background 120ms, color 120ms, border-color 120ms;
}
.vnav-logout:hover {
  background: rgba(176, 72, 72, 0.12);
  border-color: rgba(176, 72, 72, 0.4);
  color: #ff9a9a;
}

.vnav-main {
  padding: 0;
  min-height: 100vh;
}

.is-moving .vnav { transition: width 160ms ease; }
.is-moving .vnav-main { transition: margin-left 160ms ease; }

/* The server does not know the screen, so its page has the wide menu: a phone shows the narrow one from the first paint. */
@media (max-width: 767.98px) {
  .vnav-main { margin-left: 56px !important; }
  .vnav-root:not(.is-overlay) .vnav { width: 56px !important; }
}

.is-overlay .vnav {
  box-shadow: 4px 0 16px rgba(0, 0, 0, 0.4);
}
</style>
