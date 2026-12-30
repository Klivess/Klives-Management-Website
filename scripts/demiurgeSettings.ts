// What the settings form of one Steward, or of several at once, holds and sends. Kept apart from the panel so
// that the one rule that matters here is in one place: a setting he did not touch is never sent.

export type SettingValues = Record<string, any>;
/** One Steward behind the form. `values` is what the form would show for this one alone. */
export interface SettingsOwner { stewardID: string; name: string; values: SettingValues }

/** Edited as text, one site a line, and sent as a list under the server's own name. */
export const SITE_LISTS: Record<string, string> = { blockedDomainsText: 'blockedDomains', askFirstDomainsText: 'askFirstDomains' };
export const siteLines = (text: unknown) => [...new Set(String(text ?? '').split(/[\n,;\s]+/).map(x => x.trim()).filter(Boolean))];

/** The server's answer as form values. A setting this server does not know yet stays undefined where the page has to know that. */
export function settingValues(s: Record<string, any>, desktopAllocation?: string): SettingValues {
  return {
    visionEnabled: s.visionEnabled, containersEnabled: s.containersEnabled, liveActivityStreaming: s.liveActivityStreaming, desktopImage: s.desktopImage,
    instantRepliesEnabled: s.instantRepliesEnabled ?? true, momentumEnabled: s.momentumEnabled ?? true, planApprovalRequired: s.planApprovalRequired ?? false,
    allowHostShell: s.allowHostShell ?? true, allowOutboundEmail: s.allowOutboundEmail ?? true, allowAccountCreation: s.allowAccountCreation ?? true,
    allowWorkerHostShell: s.allowWorkerHostShell, workSliceTokenBudget: s.workSliceTokenBudget, contextLimitCeiling: s.contextLimitCeiling,
    blockedDomainsText: (s.blockedDomains ?? []).join('\n'), askFirstDomainsText: (s.askFirstDomains ?? []).join('\n'),
    desktopAllocation: desktopAllocation ?? 'PerAgentContainers',
  };
}

const lower = (site: string) => site.toLowerCase();

/** One form for several Stewards: null where they differ; for a list of sites, those that all of them have. */
export function sharedValues(owners: SettingsOwner[]): SettingValues {
  const [first, ...rest] = owners;
  if (!first) return {};
  const shared: SettingValues = {};
  for (const key of Object.keys(first.values)) {
    if (SITE_LISTS[key]) {
      const others = rest.map(o => new Set(siteLines(o.values[key]).map(lower)));
      shared[key] = siteLines(first.values[key]).filter(site => others.every(o => o.has(lower(site)))).join('\n');
    } else shared[key] = rest.every(o => o.values[key] === first.values[key]) ? first.values[key] : null;
  }
  return shared;
}

/** Whether he changed this one. An emptied field that stood for "they differ" is as it was. */
export const changed = (now: any, before: any) => !(now === before || (before === null && now === ''));

/** What to send for one Steward. Of a list of sites only what he added and took out is applied to the list this one has now
 *  (`owner`), so the sites only this one has stay, and so does what another page changed meanwhile. */
export function settingsPatch(owner: SettingsOwner, form: SettingValues, before: SettingValues, keys: string[]): Record<string, any> {
  const patch: Record<string, any> = {};
  for (const key of keys) {
    if (!changed(form[key], before[key])) continue;
    const list = SITE_LISTS[key];
    if (!list) { patch[key] = form[key]; continue; }
    const want = siteLines(form[key]), had = siteLines(before[key]);
    const wanted = new Set(want.map(lower)), shown = new Set(had.map(lower));
    const now = siteLines(owner.values[key]), has = new Set(now.map(lower));
    patch[list] = [...want.filter(site => !shown.has(lower(site)) || has.has(lower(site))),
      ...now.filter(site => !shown.has(lower(site)) && !wanted.has(lower(site)))];
  }
  return patch;
}
