<template>
  <div class="analytics-dashboard dch" :aria-busy="loading" @contextmenu="pageMenu">
    <h2 v-if="!compactHeader" class="dch-say">{{ isAllStewards ? 'Every Steward' : 'Analytics' }}</h2>

    <div class="dch-bar-top">
      <div class="dmap-range" role="group" aria-label="Analytics date range">
        <button v-for="option in rangeOptions" :key="option.key" type="button" :title="option.label" :aria-pressed="selectedRange === option.key" :disabled="loading" @click="selectRange(option.key)">{{ option.shortLabel }}</button>
      </div>
      <div class="dch-tools">
        <span v-if="analytics?.generatedAt" :title="updatedTitle">Updated {{ clockTime(analytics.generatedAt) }}</span>
        <label title="How much time each point covers. Charts are cut in UTC and hold up to 1,000 points.">One point per
          <select v-model="selectedBucket" class="dmx-select" aria-label="Chart interval" :disabled="loading" @change="selectedRange !== 'custom' && loadAnalytics()">
            <option value="auto">Automatic</option><option value="minute">minute</option>
            <option value="5minute">5 minutes</option><option value="15minute">15 minutes</option>
            <option value="hour">hour</option><option value="day">day</option>
            <option value="week">week</option><option value="month">month</option>
          </select>
        </label>
        <button type="button" class="dmx-btn dmx-btn--sm" :disabled="loading" @click="loadAnalytics(true)"><DemiurgeIcon name="refresh" />{{ loading ? 'Refreshing' : 'Refresh' }}</button>
      </div>
    </div>

    <form v-if="selectedRange === 'custom'" class="dch-dates" aria-label="Precise analytics range" :title="`These times are ${localTimezone}. Charts are drawn in UTC.`" @submit.prevent="loadAnalytics()">
      <label class="dmx-field"><span class="dmx-field__label">From</span><input v-model="customFrom" class="dmx-input" type="datetime-local" required aria-label="From (local time)" :disabled="loading" /></label>
      <label class="dmx-field"><span class="dmx-field__label">To</span><input v-model="customTo" class="dmx-input" type="datetime-local" required aria-label="To (local time)" :disabled="loading" /></label>
      <button type="submit" class="dmx-btn" :disabled="loading">Apply range</button>
    </form>
    <p v-if="rangeError" class="dch-fault" role="alert">{{ rangeError }}</p>

    <div v-if="(loading || building) && !analytics" class="dch-state" role="status" data-testid="analytics-building">
      <span class="dch-wait" aria-hidden="true"></span>
      <p v-if="building"><b>Putting the figures together</b>The server is reading every Steward's history. The first time after a restart takes a minute or two; this page checks back on its own.</p>
      <p v-else>Getting the figures</p>
    </div>

    <div v-else-if="error && !analytics" class="dch-state" role="alert">
      <p><b>The figures could not be loaded</b>{{ error }}</p>
      <button type="button" class="dmx-btn" @click="loadAnalytics()">Try again</button>
    </div>

    <template v-else-if="analytics">
      <p v-if="error" class="dch-fault" role="alert">{{ error }} The last figures are still shown.</p>
      <p v-if="loading" class="dch-line refresh-progress" role="status"><span class="dch-wait" aria-hidden="true"></span>Getting newer figures</p>
      <p v-else-if="building" class="dch-line refresh-progress" role="status" data-testid="analytics-stale"><span class="dch-wait" aria-hidden="true"></span>These are the last figures; newer ones are on their way</p>

      <p v-if="!isAllStewards" class="dch-say" data-testid="analytics-say">{{ say }}</p>
      <DemiurgeFigures :items="figures" :label="`Short figures, ${analytics.range.label || activeRangeLabel}`" />

      <div v-if="!hasRangeActivity" class="dch-state" role="status"><p><b>Nothing happened in this time</b>{{ emptyStateMessage }}</p></div>

      <section v-if="hasRangeActivity" class="dch-sec" aria-label="Money spent">
        <div>
          <header class="dch-head"><h3 :title="spendPanel.hint">{{ spendPanel.title }}</h3><span>{{ spendPanel.now }}</span></header>
          <div class="dch-frame"><canvas :ref="el => setCanvas('spend', el)" role="img" :aria-label="spendPanel.aria"></canvas></div>
        </div>
        <ul class="dch-rows">
          <li v-for="r in spendPanel.rows" :key="r.label" :title="r.title">
            <span class="dch-row__top"><i v-if="r.color" :style="{ background: r.color }"></i><span>{{ r.label }}</span><b>{{ r.value }}</b></span>
            <span v-if="r.share != null" class="dch-hair"><i :style="{ width: `${r.share}%`, background: r.color }"></i></span>
          </li>
        </ul>
      </section>

      <ExecutionTrends v-if="hasRangeActivity || analytics.execution" :execution="analytics.execution" :series="analytics.series" :outcomes="analytics.outcomes" :bucket="analytics.range.bucket" />

      <div v-if="rankings.length" class="dch-pair">
        <section v-for="g in rankings" :key="g.key" :aria-label="g.title">
          <header class="dch-head"><h3 :title="g.hint">{{ g.title }}</h3><span>{{ g.now }}</span></header>
          <ul class="dch-who" :class="{ 'dch-who--plain': !g.faces }">
            <li v-for="r in g.open ? g.rows : g.rows.slice(0, SHOWN)" :key="r.key" :data-testid="`${g.key}-row`" @contextmenu="r.menu($event)">
              <component :is="r.to ? NuxtLink : 'div'" :to="r.to" class="dch-who__row" :title="r.title">
                <DemiurgeFace v-if="g.faces" :name="r.name" :size="26" :state="r.state" />
                <span class="dch-who__name">{{ r.name }}</span>
                <span class="dch-who__line"><i :style="{ width: `${r.width}%` }"></i></span>
                <b>{{ r.value }}</b><small>{{ r.note }}</small>
              </component>
            </li>
          </ul>
          <button v-if="g.rows.length > SHOWN" type="button" class="dch-more" :aria-expanded="g.open" @click="opened[g.key] = !g.open">{{ g.open ? 'Show fewer' : `${g.rows.length - SHOWN} more` }}</button>
        </section>
      </div>

      <div v-if="panels.length" class="dch-pair">
        <section v-for="p in panels" :key="p.key" class="dch-sec dch-sec--half" :aria-label="p.title">
          <div>
            <header class="dch-head"><h3 :title="p.hint">{{ p.title }}</h3><span>{{ p.now }}</span></header>
            <div class="dch-frame"><canvas :ref="el => setCanvas(p.key, el)" role="img" :aria-label="p.aria"></canvas></div>
          </div>
          <ul class="dch-rows">
            <li v-for="r in p.rows" :key="r.label" :title="r.title">
              <span class="dch-row__top"><i v-if="r.color" :style="{ background: r.color }"></i><span>{{ r.label }}</span><b>{{ r.value }}</b></span>
              <span v-if="r.share != null" class="dch-hair"><i :style="{ width: `${r.share}%`, background: r.color }"></i></span>
            </li>
          </ul>
        </section>
      </div>

      <section v-if="hasRangeActivity" aria-labelledby="activity-heatmap-heading">
        <header class="dch-head">
          <h3 id="activity-heatmap-heading" title="Things that happened, by weekday and hour, UTC">When they work</h3>
          <span class="dch-week__less" aria-label="Lighter means less, brighter means more">less<i v-for="level in 5" :key="level" :style="heatLegendStyle(level)"></i>more</span>
        </header>
        <div class="dch-week" role="grid" aria-label="Activity by weekday and hour">
          <div v-for="row in heatmapRows" :key="row.day" class="dch-week__row" role="row" :aria-label="`${row.label} activity`">
            <span role="rowheader">{{ row.label }}</span>
            <i v-for="cell in row.cells" :key="cell.hour" role="gridcell" :style="heatCellStyle(cell.count)" :aria-label="`${row.fullLabel} at ${padHour(cell.hour)}:00: ${formatCount(cell.count)} events`" :title="`${row.fullLabel} ${padHour(cell.hour)}:00, ${formatCount(cell.count)} things happened`"></i>
          </div>
          <div class="dch-week__row" aria-hidden="true"><span></span><span v-for="hour in hours" :key="hour">{{ hour % 3 === 0 ? padHour(hour) : '' }}</span></div>
        </div>
      </section>

      <div>
        <button type="button" class="dch-fold" :aria-expanded="showAll" data-testid="analytics-all" @click="showAll = !showAll">All the figures<DemiurgeIcon name="chevron-down" /></button>
        <div v-if="showAll" class="dch-all">
          <section v-if="isAllStewards" aria-labelledby="steward-performance-heading">
            <header class="dch-head"><h3 id="steward-performance-heading">Every Steward</h3><span>{{ analytics.stewards.length }}</span></header>
            <div v-if="analytics.stewards.length" class="dch-scroll">
              <table class="dch-table">
                <caption>Every Steward, sortable by any column</caption>
                <thead><tr>
                  <th v-for="column in stewardColumns" :key="column.key" scope="col" :class="{ num: column.numeric }" :aria-sort="stewardAriaSort(column.key)">
                    <button type="button" :title="column.title" @click="sortStewards(column.key)">{{ column.label }} <span aria-hidden="true">{{ stewardSortIndicator(column.key) }}</span></button>
                  </th>
                </tr></thead>
                <tbody>
                  <tr v-for="row in sortedStewards" :key="row.stewardID" @contextmenu="stewardMenu($event, row)">
                    <td><NuxtLink :to="`/demiurge/${row.stewardID}`">{{ row.name || 'Untitled' }}</NuxtLink><small>since {{ formatDate(row.createdAt) }}</small></td>
                    <td>{{ statusWord(row.status) }}</td>
                    <td class="num">{{ formatMoney(row.rangeSpendUsd) }}<small v-if="stewardRowsHavePauseAccounting">{{ formatMoney(row.averageDailySpendUsd) }} a working day</small></td>
                    <td class="num">{{ formatMoney(row.tokenSpendUsd) }}<small>{{ budgetNote(row.budgetUsedPct, row.budgetUsd) }}</small></td>
                    <td class="num">{{ formatMoney(row.moneySpendUsd) }}<small>{{ budgetNote(row.moneyBudgetUsedPct, row.moneyBudgetUsd) }}</small></td>
                    <td class="num">{{ formatCount(row.rangeTokens) }}</td>
                    <td class="num">{{ formatCount(row.wakes) }}</td>
                    <td class="num">{{ formatPct(row.successRate) }}</td>
                    <td v-if="stewardRowsHavePauseAccounting" class="num">{{ formatPct(row.rangeAvailabilityPct) }}<small>{{ formatLongDuration(row.rangePausedDurationMs) }} paused</small></td>
                    <td class="num">{{ formatCount(row.activeAgents) }}<small>of {{ formatCount(row.rosterAgents) }}</small></td>
                    <td class="num">{{ formatDateTime(row.lastActivityAt) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="dch-note">No Stewards were returned for this time.</p>
          </section>

          <section v-else aria-labelledby="agent-performance-heading">
            <header class="dch-head"><h3 id="agent-performance-heading">Every agent</h3><span>{{ analytics.agents.length }}</span></header>
            <div v-if="analytics.agents.length" class="dch-scroll">
              <table class="dch-table">
                <caption>What each agent of this Steward did</caption>
                <thead><tr>
                  <th scope="col">Agent</th><th scope="col" class="num">Turns</th><th scope="col" class="num">Finished</th><th scope="col" class="num">Tokens</th><th scope="col" class="num">Spent</th>
                  <th scope="col" class="num" title="Tool calls">Actions</th><th scope="col" class="num" title="Productive actions">Moved work on</th><th scope="col" class="num">Usual turn</th>
                </tr></thead>
                <tbody>
                  <tr v-for="agent in sortedAgents" :key="agent.agentID">
                    <td>{{ agent.label || agentName(agent.agentID) }}</td>
                    <td class="num">{{ formatCount(agent.wakes) }}</td>
                    <td class="num">{{ formatPct(agent.successRate) }}</td>
                    <td class="num">{{ formatCount(agent.tokens) }}</td>
                    <td class="num">{{ formatMoney(agent.costUsd) }}</td>
                    <td class="num">{{ formatCount(agent.toolCalls) }}</td>
                    <td class="num">{{ formatCount(agent.productiveActions) }}</td>
                    <td class="num">{{ formatCompactDuration(agent.avgDurationMs) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="dch-note">No agent's work was recorded in this time.</p>
          </section>

          <section aria-labelledby="analytics-summary-heading">
            <header class="dch-head"><h3 id="analytics-summary-heading">Totals</h3><span>{{ analytics.range.label || activeRangeLabel }}</span></header>
            <dl class="dch-facts"><div v-for="m in metricCards" :key="m.label" :title="m.term"><dt>{{ m.label }}</dt><dd>{{ m.value }}</dd><dd v-if="m.detail">{{ m.detail }}</dd></div></dl>
          </section>

          <section v-if="analytics.eventTypes.length" aria-label="Everything that happened">
            <header class="dch-head"><h3 title="Event types, most frequent first">Everything that happened</h3><span>{{ formatCount(summary.events) }}</span></header>
            <dl class="dch-facts"><div v-for="e in analytics.eventTypes" :key="e.key"><dt>{{ plainWords(e.label || e.key) }}</dt><dd>{{ formatCount(e.count) }}</dd></div></dl>
          </section>

          <section aria-labelledby="prompt-cache-heading">
            <header class="dch-head">
              <h3 id="prompt-cache-heading" title="OpenRouter prompt-cache verification: cached_tokens / prompt_tokens as the provider reports them, from Demiurge requests only. Whole-answer caching is switched off so it cannot give a false result.">Reused context</h3>
              <span :title="promptCache.verdict">{{ cacheStatusLabel }}<template v-if="promptCache.lastMeasuredAt">, last measured {{ formatDateTime(promptCache.lastMeasuredAt) }}</template></span>
            </header>
            <p v-if="promptCache.verdict" class="dch-note" style="margin-bottom: 16px">{{ promptCache.verdict }}</p>
            <dl v-if="promptCache.status !== 'no-data'" class="dch-facts"><div v-for="m in cacheMetricCards" :key="m.label" :title="m.term"><dt>{{ m.label }}</dt><dd>{{ m.value }}</dd><dd>{{ m.detail }}</dd></div></dl>
          </section>

          <section v-if="promptCache.measuredRequests > 0" aria-label="Checks on reused context">
            <header class="dch-head"><h3 title="Verification gate: what must hold before the reuse figures are trusted, plus the separate whole-prompt goal">Checks on reuse</h3></header>
            <ul class="dch-checks"><li v-for="c in cacheChecks" :key="c.label" :data-met="c.met || undefined" :title="c.title"><DemiurgeIcon :name="c.met ? 'check' : 'clock'" />{{ c.label }}<b>{{ c.value }}</b></li></ul>
          </section>

          <section v-if="promptCache.breakdown.length" aria-label="Reuse by model">
            <header class="dch-head"><h3 title="Shows when calls moved to another provider, or one model reuses less than the rest">Reuse by model</h3></header>
            <div class="dch-scroll"><table class="dch-table">
              <thead><tr>
                <th scope="col">Model</th><th scope="col">Provider</th><th scope="col">Used for</th><th scope="col" class="num">Calls</th><th scope="col" class="num" title="Prompt tokens">Sent</th>
                <th scope="col" class="num" title="Cached tokens">Reused</th><th scope="col" class="num" title="Uncached tokens">Read fresh</th><th scope="col" class="num" title="Cache hit rate">Share reused</th><th scope="col" class="num" title="Zero-hit requests">Reused nothing</th>
                <th scope="col" class="num">Usual call</th><th scope="col" class="num" title="Time in our own queue">Queue</th><th scope="col" class="num" title="Time at the provider">Provider</th>
              </tr></thead>
              <tbody>
                <tr v-for="item in promptCache.breakdown" :key="item.key">
                  <td :title="item.model">{{ modelName(item.model) }}</td><td>{{ item.provider }}</td><td>{{ plainWords(item.source) }}</td>
                  <td class="num">{{ formatCount(item.requests) }}</td><td class="num">{{ formatCount(item.promptTokens) }}</td><td class="num">{{ formatCount(item.cachedTokens) }}</td><td class="num">{{ formatCount(item.uncachedTokens) }}</td>
                  <td class="num">{{ formatPct(item.cacheHitRatePct) }}</td><td class="num">{{ formatPct(item.zeroHitRatePct) }}</td><td class="num">{{ formatCompactDuration(item.averageRequestDurationMs) }}</td>
                  <td class="num">{{ item.latencyBreakdownRequests ? formatCompactDuration(item.averageQueueDurationMs) : '—' }}</td><td class="num">{{ item.latencyBreakdownRequests ? formatCompactDuration(item.averageProviderDurationMs) : '—' }}</td>
                </tr>
              </tbody>
            </table></div>
          </section>

          <section v-if="promptCache.recent.length" aria-label="Latest calls">
            <header class="dch-head"><h3 title="The provider's own counts for each call, with our queue and network time">Latest calls</h3><span>{{ promptCache.recent.length }}</span></header>
            <div class="dch-scroll"><table class="dch-table">
              <thead><tr>
                <th scope="col">When</th><th scope="col">Agent</th><th scope="col">Model</th><th scope="col">Provider</th><th scope="col" class="num">Sent</th><th scope="col" class="num">Reused</th><th scope="col" class="num">Read fresh</th><th scope="col" class="num">Share reused</th>
                <th scope="col" class="num" title="Cache write tokens">Saved for reuse</th><th scope="col" class="num">Took</th><th scope="col" class="num">Queue</th><th scope="col" class="num">Provider</th><th scope="col">Notes</th><th scope="col"><span class="dmx-sr">Copy</span></th>
              </tr></thead>
              <tbody>
                <tr v-for="sample in promptCache.recent" :key="`${sample.generationID || sample.occurredAt}-${sample.agentID}-${sample.turnIndex}`">
                  <td>{{ formatDateTime(sample.occurredAt) }}</td><td>{{ agentName(sample.agentID) }}<small>{{ sampleSteward(sample.stewardID) }}call {{ sample.turnIndex || '?' }} of its turn</small></td>
                  <td :title="sample.model">{{ modelName(sample.model) }}</td><td>{{ sample.routedProvider || 'Not told' }}</td>
                  <td class="num">{{ formatCount(sample.promptTokens) }}</td><td class="num">{{ formatCount(sample.cachedTokens) }}</td><td class="num">{{ formatCount(sample.uncachedTokens) }}</td><td class="num">{{ formatPct(sample.cacheHitRatePct) }}</td>
                  <td class="num">{{ formatCount(sample.cacheWriteTokens) }}</td><td class="num">{{ formatCompactDuration(sample.requestDurationMs) }}</td>
                  <td class="num">{{ sample.latencyBreakdownAvailable ? formatCompactDuration(sample.queueDurationMs) : '—' }}</td><td class="num">{{ sample.latencyBreakdownAvailable ? formatCompactDuration(sample.providerDurationMs) : '—' }}</td>
                  <td>{{ sampleNotes(sample) }}</td>
                  <td><button v-if="sample.generationID" type="button" title="Copy the provider's reference for this call" @click="copyText(sample.generationID)"><DemiurgeIcon name="copy" /></button></td>
                </tr>
              </tbody>
            </table></div>
          </section>

          <p v-if="coverageNote || coverageStats.length" class="dch-note">{{ [coverageNote, ...coverageStats].filter(Boolean).join(' · ') }}</p>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type Chart from 'chart.js/auto';
import { NuxtLink } from '#components';
import ExecutionTrends, { dchDraw, dchLabels } from './ExecutionTrends.vue';
import { DCH, type DchSet } from './chartColors';
import DemiurgeFace from './Face.vue';
import DemiurgeFigures from './Figures.vue';
import DemiurgeIcon from './Icon.vue';
import { useDmxMenu, type DmxMenuItem } from '~/composables/useDemiurgeMenu';
import { RequestGETFromKliveAPI } from '~/scripts/APIInterface';
import { countText, dmUsd, isUnlimited } from '~/scripts/demiurgeConsole';
import type { DmFigure } from '~/scripts/demiurgeMap';

type RangeKey = '1h' | '6h' | '24h' | '7d' | '30d' | '90d' | '365d' | 'all' | 'custom';
type ExecutionMetrics = NonNullable<InstanceType<typeof ExecutionTrends>['$props']['execution']>;
type SortDirection = 'asc' | 'desc';
type StewardSortKey =
  | 'name'
  | 'status'
  | 'rangeSpendUsd'
  | 'tokenSpendUsd'
  | 'moneySpendUsd'
  | 'rangeTokens'
  | 'wakes'
  | 'successRate'
  | 'rangeAvailabilityPct'
  | 'activeAgents'
  | 'lastActivityAt';

interface AnalyticsSummary {
  lifetimeSpendUsd: number;
  rangeSpendUsd: number;
  lifetimeMoneySpendUsd: number;
  rangeMoneySpendUsd: number;
  tokenBudgetUsd?: number;
  totalBudgetUsd?: number;
  remainingBudgetUsd?: number;
  budgetUsedPct: number;
  moneyBudgetUsd: number;
  remainingMoneyBudgetUsd: number;
  moneyBudgetUsedPct: number;
  lifetimeTokens: number;
  promptTokens: number;
  completionTokens: number;
  rangePromptTokens: number;
  rangeCompletionTokens: number;
  rangeUnclassifiedTokens: number;
  rangeTokens: number;
  events: number;
  wakes: number;
  successRate: number;
  activeDays: number;
  avgWakeDurationMs: number;
  avgCostPerWake: number;
  tools: number;
  productiveActions: number;
  artifacts: number;
  councils: number;
  councilSpendUsd: number;
  activeAgents: number;
  rosterAgents?: number;
  stewardCount?: number;
  activeStewards?: number;
  pausedStewards?: number;
  rangeTrackedDurationMs?: number;
  rangeActiveDurationMs?: number;
  rangePausedDurationMs?: number;
  rangeInactiveDurationMs?: number;
  rangeAvailabilityPct?: number;
  pauseCount?: number;
  currentPauseStartedAt?: string | null;
}

interface AnalyticsSeriesPoint {
  execution?: ExecutionMetrics;
  deferredWakes?: number;
  cancelledWakes?: number;
  date: string;
  spendUsd: number;
  moneySpendUsd: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  unclassifiedTokens: number;
  events: number;
  wakes: number;
  successfulWakes: number;
  failedWakes: number;
  toolCalls: number;
  productiveActions: number;
  activeDurationMs?: number;
  pausedDurationMs?: number;
  inactiveDurationMs?: number;
  availabilityPct?: number;
}

interface AnalyticsOutcome {
  key: string;
  label: string;
  count: number;
}

interface AnalyticsModel {
  key: string;
  label: string;
  wakes: number;
  calls: number;
  tokens: number;
  costUsd: number;
}

interface AnalyticsAgent {
  agentID: string;
  label: string;
  wakes: number;
  successRate: number;
  tokens: number;
  costUsd: number;
  toolCalls: number;
  productiveActions: number;
  avgDurationMs: number;
}

interface AnalyticsEventType {
  key: string;
  label: string;
  count: number;
}

interface AnalyticsHeatPoint {
  day: string | number;
  hour: number;
  count: number;
}

interface AnalyticsSteward {
  stewardID: string;
  name: string;
  status: string;
  createdAt: string;
  tokenSpendUsd: number;
  budgetUsd: number;
  budgetUsedPct: number;
  moneySpendUsd: number;
  moneyBudgetUsd: number;
  moneyBudgetUsedPct: number;
  rangeSpendUsd: number;
  lifetimeTokens: number;
  rangeTokens: number;
  events: number;
  wakes: number;
  successRate: number;
  activeAgents: number;
  rosterAgents?: number;
  lastActivityAt: string;
  rangeTrackedDurationMs?: number;
  rangeActiveDurationMs?: number;
  rangePausedDurationMs?: number;
  rangeInactiveDurationMs?: number;
  rangeAvailabilityPct?: number;
  pauseCount?: number;
  currentPauseStartedAt?: string | null;
  averageDailySpendUsd?: number;
  estimatedDaysRemaining?: number | null;
  estimatedExhaustionAt?: string | null;
}

interface AnalyticsStatus {
  key: string;
  label: string;
  count: number;
}

interface AnalyticsBudgetForecast {
  spentUsd: number;
  budgetUsd: number;
  remainingUsd: number;
  usedPct: number;
  averageDailySpendUsd: number;
  calendarAverageDailySpendUsd?: number;
  currentActiveDailySpendUsd?: number;
  currentlyPaused?: boolean;
  currentlyActive?: boolean;
  estimatedDaysRemaining?: number | null;
  estimatedExhaustionAt?: string | null;
}

interface PromptCacheSeriesPoint {
  date: string;
  requests: number;
  promptTokens: number;
  cachedTokens: number;
  uncachedTokens: number;
  cacheHitRatePct: number;
  averageRequestDurationMs: number;
}

interface PromptCacheBreakdown {
  key: string;
  provider: string;
  model: string;
  source: string;
  requests: number;
  zeroHitRequests: number;
  promptTokens: number;
  cachedTokens: number;
  uncachedTokens: number;
  cacheHitRatePct: number;
  zeroHitRatePct: number;
  averageRequestDurationMs: number;
  latencyBreakdownRequests: number;
  averageQueueDurationMs: number;
  averageProviderDurationMs: number;
}

interface PromptCacheSample {
  occurredAt: string;
  stewardID: string;
  wakeID?: string | null;
  agentID: string;
  source: string;
  turnIndex: number;
  model: string;
  provider: string;
  routedProvider?: string | null;
  routerStrategy?: string | null;
  routerAttempt?: number | null;
  generationID?: string | null;
  promptTokens: number;
  cachedTokens: number;
  uncachedTokens: number;
  cacheWriteTokens: number;
  cacheHitRatePct: number;
  requestDurationMs: number;
  queueDurationMs: number;
  providerDurationMs: number;
  latencyBreakdownAvailable: boolean;
  contextWasCompacted: boolean;
  responseCacheStatus?: string | null;
}

interface PromptCacheAnalytics {
  telemetryVersion: string;
  status: 'no-data' | 'warming' | 'healthy' | 'degraded' | string;
  verdict: string;
  measurementStartedAt?: string | null;
  lastMeasuredAt?: string | null;
  requests: number;
  measuredRequests: number;
  hitRequests: number;
  zeroHitRequests: number;
  promptTokens: number;
  cachedTokens: number;
  uncachedTokens: number;
  cacheWriteTokens: number;
  cacheHitRatePct: number;
  targetCacheHitRatePct: number;
  meetsCacheHitTarget: boolean;
  targetUncachedTokenBudget: number;
  excessUncachedTokens: number;
  reusablePrefixSamples: number;
  reusablePrefixTokens: number;
  reusedPrefixTokens: number;
  reusablePrefixEfficiencyPct: number;
  targetReusablePrefixEfficiencyPct: number;
  meetsReusablePrefixTarget: boolean;
  zeroHitRatePct: number;
  telemetryCoveragePct: number;
  averagePromptTokens: number;
  averageUncachedTokens: number;
  averageRequestDurationMs: number;
  latencyBreakdownRequests: number;
  averageQueueDurationMs: number;
  averageProviderDurationMs: number;
  latencyBreakdownCoveragePct: number;
  firstTurnRequests: number;
  firstTurnHitRatePct: number;
  continuationRequests: number;
  continuationHitRatePct: number;
  compactedRequests: number;
  compactionRatePct: number;
  routedProviderSamples: number;
  routedProviderCoveragePct: number;
  providerComparisons: number;
  providerSwitches: number;
  providerStabilityPct: number;
  responseCacheHits: number;
  series: PromptCacheSeriesPoint[];
  breakdown: PromptCacheBreakdown[];
  recent: PromptCacheSample[];
}

interface AnalyticsPayload {
  execution?: ExecutionMetrics | null;
  scope: string;
  generatedAt: string;
  buildDurationMs?: number;
  range: { key: string; label: string; bucket?: string; fromUtc?: string | null; toUtc?: string | null };
  steward?: { stewardID?: string; name?: string } | null;
  summary: AnalyticsSummary;
  series: AnalyticsSeriesPoint[];
  outcomes: AnalyticsOutcome[];
  models: AnalyticsModel[];
  agents: AnalyticsAgent[];
  eventTypes: AnalyticsEventType[];
  heatmap: AnalyticsHeatPoint[];
  budget?: AnalyticsBudgetForecast;
  stewards: AnalyticsSteward[];
  statuses: AnalyticsStatus[];
  coverage?: unknown;
  promptCache: PromptCacheAnalytics;
}

interface MetricCard {
  label: string;
  value: string;
  detail?: string;
  /** The precise name of the figure, for the tooltip. */
  term?: string;
}

const props = withDefaults(defineProps<{
  stewardId?: string;
  allStewards?: boolean;
  /** The host page already names the view: drop the eyebrow and title, keep the controls. */
  compactHeader?: boolean;
}>(), {
  stewardId: '',
  allStewards: false,
  compactHeader: false,
});
// The Demiurge console's Analytics page writes its one-line verdict from the same payload.
const emit = defineEmits<{ (e: 'loaded', payload: any): void }>();

/** The tables and every last figure, folded away until asked for. */
const showAll = ref(false);

const rangeOptions: Array<{ key: RangeKey; label: string; shortLabel: string }> = [
  { key: '1h', label: 'Last hour', shortLabel: '1h' },
  { key: '6h', label: 'Last 6 hours', shortLabel: '6h' },
  { key: '24h', label: 'Last 24 hours', shortLabel: '24h' },
  { key: '7d', label: 'Last 7 days', shortLabel: '7d' },
  { key: '30d', label: 'Last 30 days', shortLabel: '30d' },
  { key: '90d', label: 'Last 90 days', shortLabel: '90d' },
  { key: '365d', label: 'Last year', shortLabel: '1y' },
  { key: 'all', label: 'All time', shortLabel: 'All' },
  { key: 'custom', label: 'Custom range', shortLabel: 'Custom' },
];

const isAllStewards = computed(() => props.allStewards);
const selectedRange = ref<RangeKey>('24h');
const selectedBucket = ref('auto');
const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function localInputValue(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
const customFrom = ref(localInputValue(new Date(Date.now() - 86_400_000)));
const customTo = ref(localInputValue(new Date()));
const rangeError = ref('');
const analytics = ref<AnalyticsPayload | null>(null);
const loading = ref(false);
const error = ref('');
const lastLoadMs = ref(0);
/** The server is building this report (202) or replacing the stale one it answered with. */
const building = ref(false);
let requestGeneration = 0;
let requestController: AbortController | null = null;
let retryTimer: number | undefined;

/** Asks again shortly while the server builds; a hidden tab waits until it is looked at. */
function scheduleRetry(ms: number) {
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => {
    if (document.visibilityState === 'visible') void loadAnalytics();
    else scheduleRetry(ms);
  }, ms);
}

const canvases: Record<string, HTMLCanvasElement | null> = {};
function setCanvas(key: string, el: unknown) { canvases[key] = el instanceof HTMLCanvasElement ? el : null; }
let charts: Chart[] = [];

const EMPTY_SUMMARY: AnalyticsSummary = {
  lifetimeSpendUsd: 0,
  rangeSpendUsd: 0,
  lifetimeMoneySpendUsd: 0,
  rangeMoneySpendUsd: 0,
  budgetUsedPct: 0,
  moneyBudgetUsd: 0,
  remainingMoneyBudgetUsd: 0,
  moneyBudgetUsedPct: 0,
  lifetimeTokens: 0,
  promptTokens: 0,
  completionTokens: 0,
  rangePromptTokens: 0,
  rangeCompletionTokens: 0,
  rangeUnclassifiedTokens: 0,
  rangeTokens: 0,
  events: 0,
  wakes: 0,
  successRate: 0,
  activeDays: 0,
  avgWakeDurationMs: 0,
  avgCostPerWake: 0,
  tools: 0,
  productiveActions: 0,
  artifacts: 0,
  councils: 0,
  councilSpendUsd: 0,
  activeAgents: 0,
};

const EMPTY_PROMPT_CACHE: PromptCacheAnalytics = {
  telemetryVersion: 'projects-prefix-v2',
  status: 'no-data',
  verdict: 'No post-fix OpenRouter Demiurge requests are in this range yet.',
  requests: 0,
  measuredRequests: 0,
  hitRequests: 0,
  zeroHitRequests: 0,
  promptTokens: 0,
  cachedTokens: 0,
  uncachedTokens: 0,
  cacheWriteTokens: 0,
  cacheHitRatePct: 0,
  targetCacheHitRatePct: 99.7,
  meetsCacheHitTarget: false,
  targetUncachedTokenBudget: 0,
  excessUncachedTokens: 0,
  reusablePrefixSamples: 0,
  reusablePrefixTokens: 0,
  reusedPrefixTokens: 0,
  reusablePrefixEfficiencyPct: 0,
  targetReusablePrefixEfficiencyPct: 99.7,
  meetsReusablePrefixTarget: false,
  zeroHitRatePct: 0,
  telemetryCoveragePct: 0,
  averagePromptTokens: 0,
  averageUncachedTokens: 0,
  averageRequestDurationMs: 0,
  latencyBreakdownRequests: 0,
  averageQueueDurationMs: 0,
  averageProviderDurationMs: 0,
  latencyBreakdownCoveragePct: 0,
  firstTurnRequests: 0,
  firstTurnHitRatePct: 0,
  continuationRequests: 0,
  continuationHitRatePct: 0,
  compactedRequests: 0,
  compactionRatePct: 0,
  routedProviderSamples: 0,
  routedProviderCoveragePct: 0,
  providerComparisons: 0,
  providerSwitches: 0,
  providerStabilityPct: 0,
  responseCacheHits: 0,
  series: [],
  breakdown: [],
  recent: [],
};

const summary = computed<AnalyticsSummary>(() => analytics.value?.summary ?? EMPTY_SUMMARY);
const promptCache = computed<PromptCacheAnalytics>(() => analytics.value?.promptCache ?? EMPTY_PROMPT_CACHE);
const cacheStatusLabel = computed(() => ({
  'no-data': 'Nothing measured yet',
  warming: 'Still measuring',
  healthy: 'Working as it should',
  degraded: 'Reusing less than it should',
}[promptCache.value.status] ?? promptCache.value.status));

/** `term` is the precise name of the figure, shown when the pointer rests on it. */
const cacheMetricCards = computed<MetricCard[]>(() => {
  const v = promptCache.value;
  return [
    { label: 'Reused', term: 'Weighted cache hit rate', value: formatPct(v.cacheHitRatePct), detail: `${formatCount(v.cachedTokens)} of ${formatCount(v.promptTokens)} tokens sent` },
    { label: 'Of what could be reused', term: 'Reusable-prefix efficiency: the part that could be reused, against the call before it', value: formatPct(v.reusablePrefixEfficiencyPct), detail: `${formatCount(v.reusedPrefixTokens)} of ${formatCount(v.reusablePrefixTokens)}, over ${formatCount(v.reusablePrefixSamples)} comparisons` },
    { label: `Short of the ${numeric(v.targetCacheHitRatePct) || 99.7}% goal by`, term: 'Raw cache-hit target gap, in uncached tokens', value: v.meetsCacheHitTarget ? 'Met' : formatCount(v.excessUncachedTokens), detail: v.meetsCacheHitTarget ? `${formatCount(v.uncachedTokens)} read fresh, ${formatCount(v.targetUncachedTokenBudget)} allowed` : `tokens above the ${formatCount(v.targetUncachedTokenBudget)} allowed` },
    { label: 'Read fresh', term: 'Uncached prefill tokens', value: formatCount(v.uncachedTokens), detail: `${formatCount(v.averageUncachedTokens)} in a usual call` },
    { label: 'Calls that reused nothing', term: 'Zero-hit requests', value: formatPct(v.zeroHitRatePct), detail: `${formatCount(v.zeroHitRequests)} of ${formatCount(v.measuredRequests)}` },
    { label: 'Reused within a turn', term: 'Continuation hit rate', value: formatPct(v.continuationHitRatePct), detail: `${formatCount(v.continuationRequests)} calls` },
    { label: 'Reused as a turn starts', term: 'First-turn hit rate', value: formatPct(v.firstTurnHitRatePct), detail: `${formatCount(v.firstTurnRequests)} calls` },
    { label: 'Stayed with one provider', term: 'Provider stability, and how often the provider was reported at all', value: formatPct(v.providerStabilityPct), detail: `${formatCount(v.providerSwitches)} switches, known for ${formatPct(v.routedProviderCoveragePct)} of calls` },
    { label: 'Calls measured', term: 'Telemetry coverage', value: formatPct(v.telemetryCoveragePct), detail: `${formatCount(v.measuredRequests)} of ${formatCount(v.requests)}` },
    { label: 'Usual call', term: 'Average latency', value: formatCompactDuration(v.averageRequestDurationMs), detail: v.latencyBreakdownRequests > 0 ? `${formatCompactDuration(v.averageQueueDurationMs)} in our queue, ${formatCompactDuration(v.averageProviderDurationMs)} at the provider (split known for ${formatPct(v.latencyBreakdownCoveragePct)})` : 'queue and provider time not split yet' },
    { label: 'Saved for reuse', term: 'Cache write tokens. Can be zero where the provider caches on its own.', value: formatCount(v.cacheWriteTokens), detail: 'tokens' },
    { label: 'Contexts shortened', term: 'Compaction rate', value: formatPct(v.compactionRatePct), detail: `${formatCount(v.compactedRequests)} calls` },
    { label: 'Whole answers reused', term: 'Response-cache hits. Must stay at zero.', value: formatCount(v.responseCacheHits), detail: 'should stay at zero' },
    { label: 'Measured since', term: `Measurement window${v.telemetryVersion ? `, telemetry ${v.telemetryVersion}` : ''}`, value: v.measurementStartedAt ? formatDate(v.measurementStartedAt) : 'Not started', detail: '' },
  ];
});
const cacheChecks = computed(() => {
  const v = promptCache.value;
  return [
    { label: 'Enough calls to judge', met: v.measuredRequests >= 20 && v.promptTokens >= 1_000_000 && v.reusablePrefixSamples >= 10, value: `${formatCount(v.measuredRequests)} calls, ${formatCount(v.reusablePrefixSamples)} comparable`, title: 'Clean sample: 20 requests, 1M prompt tokens, 10 comparisons' },
    { label: `Reuses at least ${formatPct(v.targetReusablePrefixEfficiencyPct)} of what it could`, met: v.meetsReusablePrefixTarget, value: formatPct(v.reusablePrefixEfficiencyPct), title: 'Reusable-prefix efficiency' },
    { label: 'Provider known, and the same one, 95% of the time', met: v.routedProviderCoveragePct >= 95 && v.providerStabilityPct >= 95, value: `${formatPct(v.routedProviderCoveragePct)} and ${formatPct(v.providerStabilityPct)}`, title: 'Provider route coverage and stability' },
    { label: 'At least 95% of calls measured', met: v.telemetryCoveragePct >= 95, value: formatPct(v.telemetryCoveragePct), title: 'Telemetry coverage' },
    { label: 'No whole answers reused', met: v.responseCacheHits === 0, value: formatCount(v.responseCacheHits), title: 'Response-cache hits' },
    { label: `Goal: ${formatPct(v.targetCacheHitRatePct)} of everything sent`, met: v.meetsCacheHitTarget, value: formatPct(v.cacheHitRatePct), title: 'Whole-prompt stretch target' },
  ];
});
const activeRangeLabel = computed(() =>
  rangeOptions.find(option => option.key === selectedRange.value)?.label ?? 'Selected range');

const hasPauseAccounting = computed(() => {
  const value = analytics.value?.summary;
  if (!value) return false;
  return [
    'rangeTrackedDurationMs',
    'rangeActiveDurationMs',
    'rangePausedDurationMs',
    'rangeInactiveDurationMs',
    'rangeAvailabilityPct',
  ].some(key => Object.prototype.hasOwnProperty.call(value, key));
});

const pauseSummaryDetail = computed(() => {
  const value = summary.value;
  const pauses = numeric(value.pauseCount);
  return [
    `${formatLongDuration(value.rangeActiveDurationMs)} running`,
    `${formatLongDuration(value.rangePausedDurationMs)} paused`,
    numeric(value.rangeInactiveDurationMs) > 0
      ? `${formatLongDuration(value.rangeInactiveDurationMs)} not running`
      : '',
    `${formatCount(pauses)} ${pauses === 1 ? 'pause' : 'pauses'}`,
    value.currentPauseStartedAt
      ? isAllStewards.value
        ? `earliest current pause ${formatDateTime(value.currentPauseStartedAt)}`
        : `paused since ${formatDateTime(value.currentPauseStartedAt)}`
      : '',
  ].filter(Boolean).join(', ');
});

const emptyStateMessage = computed(() => {
  if (hasPauseAccounting.value && numeric(summary.value.rangePausedDurationMs) > 0) {
    const entirelyPaused = numeric(summary.value.rangeActiveDurationMs) <= 0
      && numeric(summary.value.rangeInactiveDurationMs) <= 0;
    if (isAllStewards.value) {
      return `No agent ran. Stewards were paused for ${formatLongDuration(summary.value.rangePausedDurationMs)} in total.`;
    }
    return entirelyPaused
      ? 'The Steward was paused the whole time.'
      : `The Steward was paused for ${formatLongDuration(summary.value.rangePausedDurationMs)} of it.`;
  }
  return 'Try a longer time, or come back once an agent has finished a turn.';
});

const hasRangeActivity = computed(() => {
  if (!analytics.value) return false;
  const value = analytics.value.summary;
  return Boolean(
    numeric(value.rangeSpendUsd)
    || numeric(value.rangeMoneySpendUsd)
    || numeric(value.rangeTokens)
    || numeric(value.events)
    || numeric(value.wakes)
    || analytics.value.series.some(point =>
      numeric(point.spendUsd)
      || numeric(point.moneySpendUsd)
      || numeric(point.totalTokens)
      || numeric(point.events)
      || numeric(point.wakes))
    || analytics.value.outcomes.some(item => numeric(item.count))
    || analytics.value.models.some(item => numeric(item.tokens) || numeric(item.costUsd))
    || analytics.value.eventTypes.some(item => numeric(item.count))
    || analytics.value.heatmap.some(item => numeric(item.count)));
});

const metricCards = computed<MetricCard[]>(() => {
  const v = summary.value;
  const forecast = analytics.value?.budget;
  const rate = isAllStewards.value
    ? forecast?.currentActiveDailySpendUsd ?? forecast?.averageDailySpendUsd
    : forecast?.averageDailySpendUsd;
  const calendarRate = forecast?.calendarAverageDailySpendUsd;
  const aDay = `${formatMoney(rate)} a working day`;
  let runwayDetail = aDay;
  if (isAllStewards.value && forecast?.currentlyActive === false) {
    runwayDetail = forecast.currentlyPaused ? 'spending is paused, no Steward is running' : 'no Steward is running';
  } else if (!isAllStewards.value && forecast?.currentlyPaused) {
    runwayDetail = `on hold while paused, ${aDay}`;
  } else if (!isAllStewards.value && forecast?.currentlyActive === false) {
    runwayDetail = `on hold while not running, ${aDay}`;
  } else if (forecast?.estimatedExhaustionAt) {
    runwayDetail = `until about ${formatDate(forecast.estimatedExhaustionAt)} at this pace`;
  } else if (hasPauseAccounting.value && numeric(calendarRate) !== numeric(rate)) {
    runwayDetail = `${aDay}, ${formatMoney(calendarRate)} a calendar day`;
  }

  return [
    { label: 'Spent on models', term: 'Token spend in range', value: formatMoney(v.rangeSpendUsd), detail: `${formatMoney(v.lifetimeSpendUsd)} since the start` },
    { label: 'Real money spent, ever', term: 'Real-money spend, lifetime', value: formatMoney(v.lifetimeMoneySpendUsd), detail: `${formatMoney(v.rangeMoneySpendUsd)} in this time, ${formatMoney(v.remainingMoneyBudgetUsd)} left` },
    { label: 'Tokens', term: 'Tokens in range', value: formatCount(v.rangeTokens), detail: `${formatCount(v.lifetimeTokens)} since the start` },
    { label: 'Tokens written', term: 'Completion tokens', value: formatCount(v.rangeCompletionTokens), detail: `${formatCount(v.rangePromptTokens)} sent` },
    { label: 'Agent turns', term: 'Wake cycles', value: formatCount(v.wakes), detail: `${formatPct(v.successRate)} finished` },
    { label: 'A usual turn', term: 'Average cost and length of a wake', value: formatMoney(v.avgCostPerWake), detail: `takes ${formatCompactDuration(v.avgWakeDurationMs)}` },
    { label: 'Things that happened', term: 'Events', value: formatCount(v.events), detail: `on ${countText(numeric(v.activeDays), 'day')}` },
    { label: 'Actions', term: 'Tool calls', value: formatCount(v.tools), detail: `${formatCount(v.productiveActions)} moved work on` },
    ...(hasPauseAccounting.value ? [{ label: 'Time running', term: isAllStewards.value ? 'Fleet availability' : 'Range availability', value: formatPct(v.rangeAvailabilityPct), detail: pauseSummaryDetail.value }] : []),
    { label: 'Budget lasts about', term: 'Estimated active runway', value: formatRunway(forecast?.estimatedDaysRemaining), detail: runwayDetail },
    { label: 'Budget', term: 'Token budget', value: budgetText(isAllStewards.value ? v.totalBudgetUsd : v.tokenBudgetUsd), detail: `${formatPct(v.budgetUsedPct)} used` },
    { label: 'Budget left', term: 'Budget remaining', value: budgetText(v.remainingBudgetUsd), detail: `${formatMoney(v.lifetimeSpendUsd)} spent` },
    ...(isAllStewards.value ? [{ label: 'Stewards', value: formatCount(v.stewardCount), detail: `${formatCount(v.activeStewards)} running, ${formatCount(v.pausedStewards)} paused` }] : []),
    { label: 'Agents running', value: formatCount(v.activeAgents), detail: `of ${formatCount(v.rosterAgents)} on the team${isAllStewards.value ? 's' : `, ${analytics.value?.agents.length ?? 0} worked in this time`}` },
    { label: 'Things made', term: 'Artifacts', value: formatCount(v.artifacts), detail: 'since the start' },
    { label: 'Councils', term: 'Several agents argue a decision out', value: formatCount(v.councils), detail: `${formatMoney(v.councilSpendUsd)}, counted in the spending above` },
  ];
});

// ───────────────────────────── the page ─────────────────────────────

const inRange = computed(() => {
  const label = analytics.value?.range.label || activeRangeLabel.value;
  return /^last/i.test(label) ? `in the ${label.toLowerCase()}` : /^all/i.test(label) ? 'since the start' : 'in the chosen time';
});
const spentInRange = computed(() => numeric(summary.value.rangeSpendUsd) + numeric(summary.value.rangeMoneySpendUsd));
/** One sentence for a page that shows a single Steward; the fleet page writes its own as its title. */
const say = computed(() => {
  const turns = numeric(summary.value.wakes), moved = analytics.value?.execution?.productiveRate;
  if (!turns) return `Nothing ran ${inRange.value}`;
  return `${dmUsd(spentInRange.value)} over ${countText(turns, 'agent turn')} ${inRange.value}${moved == null ? '' : `, ${Math.round(moved)}% moved work on`}`;
});

const figures = computed<DmFigure[]>(() => {
  const v = summary.value, s = analytics.value?.series ?? [], money = numeric(v.rangeMoneySpendUsd), cache = promptCache.value;
  const moved = analytics.value?.execution?.productiveRate, budget = numeric(isAllStewards.value ? v.totalBudgetUsd : v.tokenBudgetUsd), used = numeric(v.budgetUsedPct);
  const out: DmFigure[] = [
    { label: 'Spent', value: dmUsd(spentInRange.value), sub: money > 0 ? `${dmUsd(v.rangeSpendUsd)} models, ${dmUsd(money)} other` : 'all on models', trend: s.map(p => numeric(p.spendUsd) + numeric(p.moneySpendUsd)) },
    { label: 'Agent turns', title: 'Wake cycles', value: formatCount(v.wakes), sub: numeric(v.successRate) ? `${Math.round(numeric(v.successRate))}% finished` : 'by every agent', trend: s.map(p => numeric(p.wakes)), bars: true },
  ];
  if (moved != null) out.push({ label: 'Moved work on', title: 'Productive wakes', value: `${Math.round(moved)}%`, sub: 'of measured turns', trend: s.map(p => numeric(p.execution?.productiveRate)) });
  if (numeric(v.tools)) out.push({ label: 'Actions', title: 'Tool calls', value: formatCount(v.tools), sub: `${formatCount(v.productiveActions)} moved work on`, trend: s.map(p => numeric(p.toolCalls)), bars: true });
  if (numeric(v.rangeTokens)) out.push({ label: 'Tokens', value: formatCount(v.rangeTokens), sub: cache.measuredRequests ? `${Math.round(numeric(cache.cacheHitRatePct))}% reused` : `${formatCount(v.lifetimeTokens)} so far`, trend: s.map(p => numeric(p.totalTokens)) });
  if (hasPauseAccounting.value && numeric(v.rangeTrackedDurationMs)) out.push({ label: 'Time running', title: pauseSummaryDetail.value, value: `${Math.round(numeric(v.rangeAvailabilityPct))}%`, sub: `${formatLongDuration(v.rangePausedDurationMs)} paused`, share: numeric(v.rangeAvailabilityPct) });
  if (budget > 0 && !isUnlimited(budget)) out.push({ label: 'Budget used', title: `Lasts about: ${formatRunway(analytics.value?.budget?.estimatedDaysRemaining)}`, value: `${Math.round(used)}%`, sub: `${dmUsd(v.remainingBudgetUsd)} left`, share: used, low: used >= 90 });
  if (isAllStewards.value && numeric(v.stewardCount)) out.push({ label: 'Stewards', value: formatCount(v.stewardCount), sub: `${formatCount(v.activeStewards)} running`, share: 100 * numeric(v.activeStewards) / numeric(v.stewardCount) });
  else if (numeric(v.rosterAgents)) out.push({ label: 'Agents', value: formatCount(v.rosterAgents), sub: `${formatCount(v.activeAgents)} running`, share: 100 * numeric(v.activeAgents) / numeric(v.rosterAgents) });
  return out;
});

interface Row { label: string; value: string; color?: string; share?: number | null; title?: string }
interface Panel { key: string; title: string; hint: string; now: string; aria: string; rows: Row[]; draw: (canvas: HTMLCanvasElement) => Chart }

const seriesLabels = (points: { date: string }[]) => dchLabels(points.map(p => p.date), analytics.value?.range.bucket);
const partOf = (value: number, total: number) => total > 0 ? 100 * value / total : 0;

const spendPanel = computed<Panel>(() => {
  const v = summary.value, s = analytics.value?.series ?? [], money = numeric(v.rangeMoneySpendUsd), models = numeric(v.rangeSpendUsd);
  const sets: DchSet[] = [{ label: 'On models', color: DCH.main, values: s.map(p => numeric(p.spendUsd)), fill: true }];
  if (money > 0) sets.push({ label: 'Real money', color: DCH.good, values: s.map(p => numeric(p.moneySpendUsd)) });
  const forecast = analytics.value?.budget;
  return {
    key: 'spend', title: 'Money spent', hint: 'What the models cost, and any real money paid out, in each interval, UTC', now: dmUsd(models + money),
    aria: `Spend over time for ${analytics.value?.range.label || activeRangeLabel.value}`,
    rows: [
      { label: 'On models', value: dmUsd(models), color: DCH.main, share: money > 0 ? partOf(models, models + money) : null },
      ...(money > 0 ? [{ label: 'Real money', value: dmUsd(money), color: DCH.good, share: partOf(money, models + money), title: 'Paid out of the money budget, for example for a domain' }] : []),
      ...(numeric(v.avgCostPerWake) ? [{ label: 'A usual turn', value: formatMoney(v.avgCostPerWake), title: `Average cost of a wake. It takes ${formatCompactDuration(v.avgWakeDurationMs)}.` }] : []),
      ...(numeric(forecast?.averageDailySpendUsd) ? [{ label: 'A working day', value: dmUsd(forecast!.averageDailySpendUsd), title: 'Average over the days it was running' }] : []),
      ...(numeric(v.councilSpendUsd) ? [{ label: 'On councils', value: dmUsd(v.councilSpendUsd), title: 'Several agents arguing a decision out. Already counted in the spending on models.' }] : []),
      ...(numeric(v.lifetimeSpendUsd) ? [{ label: 'Since the start', value: dmUsd(numeric(v.lifetimeSpendUsd) + numeric(v.lifetimeMoneySpendUsd)) }] : []),
      ...(numeric(forecast?.estimatedDaysRemaining) ? [{ label: 'Budget lasts about', value: formatRunway(forecast!.estimatedDaysRemaining), title: forecast!.estimatedExhaustionAt ? `Until about ${formatDate(forecast!.estimatedExhaustionAt)} at this pace` : undefined }] : []),
    ],
    draw: canvas => dchDraw(canvas, { type: 'line', labels: seriesLabels(s), sets, format: axisMoney }),
  };
});

const panels = computed<Panel[]>(() => {
  const a = analytics.value;
  if (!a) return [];
  const v = summary.value, s = a.series, range = a.range.label || activeRangeLabel.value, out: Panel[] = [], cache = promptCache.value;
  if (hasRangeActivity.value && numeric(v.rangeTokens) > 0) {
    const kinds = [
      { label: 'Sent', color: DCH.main, field: 'promptTokens', total: numeric(v.rangePromptTokens), title: 'Prompt tokens: what the models read' },
      { label: 'Written', color: DCH.good, field: 'completionTokens', total: numeric(v.rangeCompletionTokens), title: 'Completion tokens: what the models wrote' },
      { label: 'Not split', color: DCH.quiet, field: 'unclassifiedTokens', total: numeric(v.rangeUnclassifiedTokens), title: 'Unclassified: older records do not say which kind' },
    ] as const;
    const shown = kinds.filter(k => k.total > 0 || s.some(p => numeric(p[k.field]) > 0));
    out.push({ key: 'tokens', title: 'Tokens', hint: 'What the models read and wrote in each interval, UTC', now: formatCount(v.rangeTokens), aria: `Token mix for ${range}`,
      rows: shown.map(k => ({ label: k.label, value: formatCount(k.total), color: k.color, share: partOf(k.total, numeric(v.rangeTokens)), title: k.title })),
      draw: canvas => dchDraw(canvas, { type: 'bar', labels: seriesLabels(s), format: formatCount, sets: shown.map(k => ({ label: k.label, color: k.color, values: s.map(p => numeric(p[k.field])) })) }) });
  }
  if (hasRangeActivity.value && (numeric(v.events) > 0 || a.eventTypes.length)) {
    const top = [...a.eventTypes].sort((x, y) => numeric(y.count) - numeric(x.count)).slice(0, 6), most = numeric(top[0]?.count);
    out.push({ key: 'events', title: 'What happened', hint: 'Events: everything the Stewards recorded in each interval, UTC', now: formatCount(v.events), aria: `Events trend for ${range}`,
      rows: top.map(e => ({ label: plainWords(e.label || e.key), value: formatCount(e.count), share: partOf(numeric(e.count), most) })),
      draw: canvas => dchDraw(canvas, { type: 'bar', labels: seriesLabels(s), format: formatCount, whole: true, sets: [{ label: 'Things happened', color: DCH.main, values: s.map(p => numeric(p.events)) }],
        note: i => [`${countText(numeric(s[i]?.wakes), 'agent turn')}, ${countText(numeric(s[i]?.toolCalls), 'action')}, ${formatCount(s[i]?.productiveActions)} moved work on`] }) });
  }
  if (hasPauseAccounting.value && numeric(v.rangeTrackedDurationMs) > 0) {
    const all = numeric(v.rangeTrackedDurationMs);
    const kinds = [
      { label: 'Running', color: DCH.good, field: 'activeDurationMs', total: numeric(v.rangeActiveDurationMs) },
      { label: 'Paused', color: DCH.main, field: 'pausedDurationMs', total: numeric(v.rangePausedDurationMs) },
      { label: 'Not running', color: DCH.quiet, field: 'inactiveDurationMs', total: numeric(v.rangeInactiveDurationMs), title: 'Inactive: finished, blocked or on the shelf' },
    ] as { label: string; color: string; field: 'activeDurationMs' | 'pausedDurationMs' | 'inactiveDurationMs'; total: number; title?: string }[];
    out.push({ key: 'running', title: 'Running and paused', hint: pauseSummaryDetail.value, now: `${Math.round(numeric(v.rangeAvailabilityPct))}% of the time`, aria: `Operating, paused, and inactive time for ${range}`,
      rows: [...kinds.map(k => ({ label: k.label, value: formatLongDuration(k.total), color: k.color, share: partOf(k.total, all), title: k.title })), { label: 'Pauses', value: formatCount(v.pauseCount), title: v.currentPauseStartedAt ? `Paused since ${formatDateTime(v.currentPauseStartedAt)}` : undefined }],
      draw: canvas => dchDraw(canvas, { type: 'bar', labels: seriesLabels(s), format: x => `${Number(x.toFixed(1))} h`, sets: kinds.map(k => ({ label: k.label, color: k.color, values: s.map(p => numeric(p[k.field]) / 3_600_000) })),
        note: i => [`${formatPct(s[i]?.availabilityPct)} of the time running`] }) });
  }
  if (cache.measuredRequests > 0 && cache.series.some(p => numeric(p.requests) > 0)) {
    out.push({ key: 'reuse', title: 'Reused context', hint: 'Prompt-cache hit rate: how much of what was sent the provider already had, and charged less for', now: `${Math.round(numeric(cache.cacheHitRatePct))}%`, aria: 'OpenRouter prompt cache usage over time',
      rows: [
        { label: 'Reused', value: formatCount(cache.cachedTokens), color: DCH.main, share: partOf(cache.cachedTokens, cache.promptTokens), title: 'Cached tokens' },
        { label: 'Read fresh', value: formatCount(cache.uncachedTokens), share: partOf(cache.uncachedTokens, cache.promptTokens), title: 'Uncached tokens' },
        { label: 'Calls reusing nothing', value: formatCount(cache.zeroHitRequests), share: partOf(cache.zeroHitRequests, cache.measuredRequests), title: `Zero-hit requests, of ${formatCount(cache.measuredRequests)} measured` },
      ],
      draw: canvas => dchDraw(canvas, { type: 'line', labels: seriesLabels(cache.series), max: 100, format: x => `${Math.round(x * 10) / 10}%`,
        sets: [{ label: 'Reused', color: DCH.main, fill: true, values: cache.series.map(p => numeric(p.requests) > 0 ? numeric(p.cacheHitRatePct) : null) }],
        note: i => { const p = cache.series[i]; return p ? [`${formatCount(p.cachedTokens)} reused, ${formatCount(p.uncachedTokens)} read fresh`, `${countText(numeric(p.requests), 'call')}, ${formatCompactDuration(p.averageRequestDurationMs)} each`] : []; } }) });
  }
  return out;
});

// ───────────────────────────── who spent what ─────────────────────────────

const { openMenu, openPageMenu, copyText } = useDmxMenu();
const SHOWN = 10;
const opened = reactive<Record<string, boolean>>({});
interface Ranked { key: string; name: string; value: string; note: string; width: number; title: string; to?: string; state?: 'work' | 'need' | 'rest' | null; menu: (e: MouseEvent) => void }

/** Thin bars, longest first. Where nothing cost anything the bars show tokens instead. */
function rank<T>(items: T[], read: (item: T) => { key: string; name: string; cost: number; tokens: number; note: string; title: string; to?: string; state?: Ranked['state']; links?: DmxMenuItem[] }): { rows: Ranked[]; now: string } {
  const list = items.map(read).filter(r => r.cost > 0 || r.tokens > 0), byCost = list.some(r => r.cost > 0), size = (r: { cost: number; tokens: number }) => byCost ? r.cost : r.tokens;
  const most = Math.max(0, ...list.map(size)), total = list.reduce((sum, r) => sum + size(r), 0);
  return {
    now: byCost ? dmUsd(total) : `${formatCount(total)} tokens`,
    rows: list.sort((a, b) => size(b) - size(a)).map(r => {
      const value = byCost ? dmUsd(r.cost) : formatCount(r.tokens);
      const figure = `${r.name}: ${value}${byCost ? '' : ' tokens'} ${inRange.value}, ${Math.round(partOf(size(r), total))}% of it`;
      return { key: r.key, name: r.name, value, note: r.note, width: partOf(size(r), most), title: `${figure}. ${r.title}`, to: r.to, state: r.state,
        menu: e => openMenu(e, r.name, [...(r.links ?? []), { label: 'Copy figure', icon: 'copy', gap: !!r.links?.length, run: () => copyText(figure) }]) };
    }),
  };
}
const rankings = computed(() => {
  const a = analytics.value;
  if (!a || !hasRangeActivity.value) return [];
  const who = isAllStewards.value
    ? rank(a.stewards, r => ({ key: r.stewardID, name: r.name || 'Untitled', cost: numeric(r.rangeSpendUsd), tokens: numeric(r.rangeTokens), to: `/demiurge/${r.stewardID}`,
        state: r.status === 'Active' || r.status === 'Planning' ? 'work' as const : null, note: budgetNote(r.budgetUsedPct, r.budgetUsd), links: stewardLinks(r),
        title: `${statusWord(r.status)}. ${countText(numeric(r.wakes), 'turn')}, ${formatCount(r.rangeTokens)} tokens. ${formatMoney(r.tokenSpendUsd)} of ${budgetText(r.budgetUsd)} used since the start.` }))
    : rank(a.agents, r => ({ key: r.agentID, name: r.label || agentName(r.agentID), cost: numeric(r.costUsd), tokens: numeric(r.tokens), note: countText(numeric(r.wakes), 'turn'),
        title: `${formatPct(r.successRate)} finished, ${formatCount(r.tokens)} tokens, ${countText(numeric(r.toolCalls), 'action')}.` }));
  const models = rank(a.models, r => ({ key: r.key, name: modelName(r.label || r.key), cost: numeric(r.costUsd), tokens: numeric(r.tokens), note: `${formatCount(r.tokens)} tokens`,
    title: `${r.key}. ${countText(numeric(r.wakes), 'turn')}, ${countText(numeric(r.calls), 'call')}.` }));
  const mix = a.statuses.filter(x => numeric(x.count) > 0).map(x => `${formatCount(x.count)} ${statusWord(x.label || x.key).toLowerCase()}`).join(', ');
  return [
    { key: 'who', title: 'Who spent it', hint: isAllStewards.value ? 'Model spending of each Steward in this time' : 'Model spending of each agent in this time', faces: true, now: isAllStewards.value ? mix : who.now, rows: who.rows, open: !!opened.who },
    { key: 'model', title: 'On which models', hint: 'Cost by model', faces: false, now: models.now, rows: models.rows, open: !!opened.model },
  ].filter(g => g.rows.length);
});

const stewardLinks = (r: { stewardID: string; status: string }): DmxMenuItem[] => [
  ...(r.status === 'Archived' ? [] : [{ label: 'Open its story', icon: 'eye', to: `/demiurge?steward=${r.stewardID}` }]),
  { label: 'Open its workspace', icon: 'layers', to: `/demiurge/${r.stewardID}` },
  { label: 'Its analytics', icon: 'chart', to: `/demiurge/${r.stewardID}?tab=analytics` },
];
function stewardMenu(e: MouseEvent, r: AnalyticsSteward) {
  openMenu(e, r.name || 'Untitled', [...stewardLinks(r), { label: 'Copy figure', icon: 'copy', gap: true, run: () => copyText(`${r.name}: ${formatMoney(r.rangeSpendUsd)} ${inRange.value}`) }]);
}
function pageMenu(e: MouseEvent) {
  openPageMenu(e, isAllStewards.value ? 'Analytics' : 'Its analytics', [
    { label: 'Refresh now', icon: 'refresh', disabled: loading.value, run: () => loadAnalytics(true) },
    ...(analytics.value ? [{ label: showAll.value ? 'Fold the figures away' : 'All the figures', icon: 'plan', run: () => { showAll.value = !showAll.value; } }] : []),
    ...rangeOptions.map((o, i) => ({ label: o.label, icon: selectedRange.value === o.key ? 'check' : 'clock', disabled: loading.value, gap: i === 0, run: () => selectRange(o.key) })),
  ]);
}
defineExpose({ pageMenu });

// ───────────────────────────── plain words ─────────────────────────────

const STATUS: Record<string, string> = { active: 'Active', planning: 'Planning', paused: 'Paused', budgetpaused: 'Out of budget', blocked: 'Blocked', completed: 'Finished', archived: 'Shelved' };
const statusWord = (status: string) => STATUS[String(status ?? '').toLowerCase()] ?? (plainWords(status) || 'Not known');
/** "commander-message" and "ToolCall" as words; the server's "wake" is an agent turn on every page. */
const plainWords = (key: string) => String(key ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').trim().toLowerCase().replace(/\bwakes?\b/, 'turn').replace(/^./, c => c.toUpperCase());
const modelName = (key: string) => String(key ?? '').split('/').pop() || 'Not told';
function agentName(id: string) {
  const known = analytics.value?.agents.find(a => a.agentID === id)?.label;
  if (known) return known;
  return /^commander/i.test(id ?? '') ? 'Commander' : 'An agent';
}
const sampleSteward = (id: string) => { const name = analytics.value?.stewards.find(r => r.stewardID === id)?.name; return name ? `${name}, ` : ''; };
const sampleNotes = (x: PromptCacheSample) => [x.contextWasCompacted ? 'context shortened' : '', x.responseCacheStatus ? `whole answer: ${x.responseCacheStatus}` : '', numeric(x.routerAttempt) > 1 ? `try ${x.routerAttempt}` : ''].filter(Boolean).join(', ') || '—';
const budgetText = (value: unknown) => isUnlimited(numeric(value)) ? 'No limit' : formatMoney(value);
const budgetNote = (pct: unknown, budget: unknown) => numeric(budget) > 0 && !isUnlimited(numeric(budget)) ? `${Math.round(numeric(pct))}% of budget` : numeric(budget) > 0 ? 'no limit' : 'no budget';
const axisMoney = (value: number) => value > 0 && value < 0.095 ? `$${value.toFixed(3)}` : dmUsd(value);
const clockTime = (iso: string) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : formatDateTime(iso); };
const updatedTitle = computed(() => [
  analytics.value?.generatedAt ? formatDateTime(analytics.value.generatedAt) : '',
  lastLoadMs.value > 0 ? `answered in ${formatCompactDuration(lastLoadMs.value)}` : '',
  analytics.value?.buildDurationMs ? `put together in ${formatCompactDuration(analytics.value.buildDurationMs)}` : '',
].filter(Boolean).join(', '));

const coverageNote = computed(() => {
  const coverage = analytics.value?.coverage;
  if (typeof coverage === 'string') return coverage;
  if (!coverage || typeof coverage !== 'object') return '';
  const record = coverage as Record<string, unknown>;
  if (typeof record.note === 'string' && record.note.trim()) return record.note.trim();
  if (typeof record.label === 'string') return record.label;
  return '';
});

const coverageStats = computed(() => {
  const coverage = analytics.value?.coverage;
  if (typeof coverage === 'number' && Number.isFinite(coverage)) return [`${formatPct(coverage)} coverage`];
  if (!coverage || typeof coverage !== 'object') return [] as string[];
  const record = coverage as Record<string, unknown>;
  const stats: string[] = [];
  if (typeof record.structuredUsageCutoverAt === 'string' && record.structuredUsageCutoverAt) {
    stats.push(isAllStewards.value
      ? `First Steward journal began ${formatDate(record.structuredUsageCutoverAt)}`
      : `Usage journal since ${formatDate(record.structuredUsageCutoverAt)}`);
  }
  if (isAllStewards.value && numeric(record.journalledStewardCount) > 0) {
    stats.push(`${formatCount(record.journalledStewardCount)} journalled Stewards`);
  }
  if (
    isAllStewards.value
    && typeof record.latestStructuredUsageCutoverAt === 'string'
    && record.latestStructuredUsageCutoverAt
    && record.latestStructuredUsageCutoverAt !== record.structuredUsageCutoverAt
  ) {
    stats.push(`Latest Steward cutover ${formatDate(record.latestStructuredUsageCutoverAt)}`);
  }
  if (numeric(record.structuredUsageRecords) > 0) {
    stats.push(`${formatCount(record.structuredUsageRecords)} journalled model turns`);
  }
  if (numeric(record.utilityUsageRecords) > 0) {
    stats.push(`${formatCount(record.utilityUsageRecords)} utility turns`);
  }
  if (numeric(record.reconciliationRecords) > 0) {
    stats.push(`${formatCount(record.reconciliationRecords)} cost reconciliations`);
  }
  if (numeric(record.postCutoverUsageGaps) > 0) {
    stats.push(`${formatCount(record.postCutoverUsageGaps)} wake attribution gaps`);
  }
  if (numeric(record.postCutoverCouncilUsageGaps) > 0) {
    stats.push(`${formatCount(record.postCutoverCouncilUsageGaps)} council attribution gaps`);
  }
  if (numeric(record.lifetimeUnattributedSpendUsd) > 0) {
    stats.push(`${formatMoney(record.lifetimeUnattributedSpendUsd)} lifetime spend unattributed`);
  }
  if (numeric(record.lifetimeUnattributedTokens) > 0) {
    stats.push(`${formatCount(record.lifetimeUnattributedTokens)} lifetime tokens unattributed`);
  }
  if (hasNumericField(record, 'structuredWakeRecords')) {
    stats.push(`${formatCount(record.structuredWakeRecords)} structured wakes`);
  }
  if (hasNumericField(record, 'legacyWakeRecords')) {
    stats.push(`${formatCount(record.legacyWakeRecords)} legacy wakes`);
  }
  if (hasNumericField(record, 'provisionalCostRecords')) {
    stats.push(`${formatCount(record.provisionalCostRecords)} provisional cost records`);
  }
  if (hasNumericField(record, 'detailedTokenPct')) {
    stats.push(`${formatPct(record.detailedTokenPct)} detailed tokens`);
  }
  if (!stats.length && hasNumericField(record, 'days')) {
    stats.push(`${formatCount(record.days)} days covered`);
  }
  return stats;
});

const sortedAgents = computed(() =>
  [...(analytics.value?.agents ?? [])].sort((a, b) => numeric(b.costUsd) - numeric(a.costUsd)));

const stewardSortKey = ref<StewardSortKey>('rangeSpendUsd');
const stewardSortDirection = ref<SortDirection>('desc');
const stewardRowsHavePauseAccounting = computed(() =>
  (analytics.value?.stewards ?? []).some(row =>
    Object.prototype.hasOwnProperty.call(row, 'rangeAvailabilityPct')));
const stewardColumns = computed<Array<{ key: StewardSortKey; label: string; title?: string; numeric?: boolean }>>(() => {
  const columns: Array<{ key: StewardSortKey; label: string; title?: string; numeric?: boolean }> = [
    { key: 'name', label: 'Steward' },
    { key: 'status', label: 'Status' },
    { key: 'rangeSpendUsd', label: 'Spent', title: 'Model spending in this time', numeric: true },
    { key: 'tokenSpendUsd', label: 'Since the start', title: 'Model spending since the start', numeric: true },
    { key: 'moneySpendUsd', label: 'Real money', title: 'Real money paid out since the start', numeric: true },
    { key: 'rangeTokens', label: 'Tokens', numeric: true },
    { key: 'wakes', label: 'Turns', title: 'Agent turns (wakes)', numeric: true },
    { key: 'successRate', label: 'Finished', title: 'Share of turns that ended normally', numeric: true },
    { key: 'activeAgents', label: 'Agents running', numeric: true },
    { key: 'lastActivityAt', label: 'Last activity', numeric: true },
  ];
  if (stewardRowsHavePauseAccounting.value) {
    columns.splice(columns.length - 2, 0, {
      key: 'rangeAvailabilityPct',
      label: 'Time running',
      title: 'Availability',
      numeric: true,
    });
  }
  return columns;
});

const sortedStewards = computed(() => {
  const rows = [...(analytics.value?.stewards ?? [])];
  const direction = stewardSortDirection.value === 'asc' ? 1 : -1;
  const key = stewardSortKey.value;
  return rows.sort((a, b) => {
    const left = a[key];
    const right = b[key];
    if (key === 'lastActivityAt') {
      return (dateValue(left) - dateValue(right)) * direction;
    }
    if (typeof left === 'number' || typeof right === 'number') {
      return (numeric(left) - numeric(right)) * direction;
    }
    return String(left ?? '').localeCompare(String(right ?? ''), undefined, { sensitivity: 'base' }) * direction;
  });
});

function sortStewards(key: StewardSortKey) {
  if (stewardSortKey.value === key) {
    stewardSortDirection.value = stewardSortDirection.value === 'asc' ? 'desc' : 'asc';
    return;
  }
  stewardSortKey.value = key;
  stewardSortDirection.value = key === 'name' || key === 'status' ? 'asc' : 'desc';
}

function stewardSortIndicator(key: StewardSortKey) {
  if (stewardSortKey.value !== key) return '';
  return stewardSortDirection.value === 'asc' ? '↑' : '↓';
}

function stewardAriaSort(key: StewardSortKey): 'ascending' | 'descending' | 'none' {
  if (stewardSortKey.value !== key) return 'none';
  return stewardSortDirection.value === 'asc' ? 'ascending' : 'descending';
}

const hours = Array.from({ length: 24 }, (_, index) => index);
const DAYS = [
  { day: 0, label: 'Mon', fullLabel: 'Monday' },
  { day: 1, label: 'Tue', fullLabel: 'Tuesday' },
  { day: 2, label: 'Wed', fullLabel: 'Wednesday' },
  { day: 3, label: 'Thu', fullLabel: 'Thursday' },
  { day: 4, label: 'Fri', fullLabel: 'Friday' },
  { day: 5, label: 'Sat', fullLabel: 'Saturday' },
  { day: 6, label: 'Sun', fullLabel: 'Sunday' },
];

const heatmapRows = computed(() => {
  const counts = new Map<string, number>();
  for (const item of analytics.value?.heatmap ?? []) {
    const day = normalizeDay(item.day);
    const hour = Math.max(0, Math.min(23, Math.trunc(numeric(item.hour))));
    counts.set(`${day}:${hour}`, numeric(item.count));
  }
  return DAYS.map(day => ({
    ...day,
    cells: hours.map(hour => ({ hour, count: counts.get(`${day.day}:${hour}`) ?? 0 })),
  }));
});

const heatmapMax = computed(() =>
  Math.max(0, ...(analytics.value?.heatmap ?? []).map(item => numeric(item.count))));

function heatCellStyle(count: number) {
  if (!count || heatmapMax.value <= 0) return { backgroundColor: 'rgba(168, 176, 214, 0.05)' };
  const intensity = 0.14 + (count / heatmapMax.value) * 0.72;
  return { backgroundColor: `rgba(169, 157, 255, ${intensity.toFixed(3)})` };
}

function heatLegendStyle(level: number) {
  return { backgroundColor: `rgba(169, 157, 255, ${(0.04 + level * 0.16).toFixed(2)})` };
}

function normalizeDay(value: string | number): number {
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const day = Math.trunc(Number(value));
    return Math.max(0, Math.min(6, day));
  }
  const normalized = String(value).trim().toLowerCase();
  const names = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const match = names.findIndex(name => normalized.startsWith(name));
  return match >= 0 ? match : 0;
}

function normalizePayload(raw: any): AnalyticsPayload {
  return {
    scope: String(raw?.scope ?? (isAllStewards.value ? 'all' : 'steward')),
    generatedAt: String(raw?.generatedAt ?? ''),
    buildDurationMs: numeric(raw?.buildDurationMs),
    range: {
      key: String(raw?.range?.key ?? selectedRange.value),
      label: String(raw?.range?.label ?? activeRangeLabel.value),
      bucket: String(raw?.range?.bucket ?? 'day'),
      fromUtc: raw?.range?.fromUtc ?? null,
      toUtc: raw?.range?.toUtc ?? null,
    },
    steward: raw?.steward && typeof raw.steward === 'object' ? raw.steward : null,
    summary: { ...EMPTY_SUMMARY, ...(raw?.summary && typeof raw.summary === 'object' ? raw.summary : {}) },
    series: arrayOrEmpty<AnalyticsSeriesPoint>(raw?.series),
    execution: raw?.execution ?? null,
    outcomes: arrayOrEmpty<AnalyticsOutcome>(raw?.outcomes),
    models: arrayOrEmpty<AnalyticsModel>(raw?.models),
    agents: arrayOrEmpty<AnalyticsAgent>(raw?.agents),
    eventTypes: arrayOrEmpty<AnalyticsEventType>(raw?.eventTypes),
    heatmap: arrayOrEmpty<AnalyticsHeatPoint>(raw?.heatmap),
    budget: raw?.budget && typeof raw.budget === 'object' ? raw.budget : undefined,
    stewards: arrayOrEmpty<AnalyticsSteward>(raw?.stewards),
    statuses: arrayOrEmpty<AnalyticsStatus>(raw?.statuses),
    coverage: raw?.coverage,
    promptCache: raw?.promptCache && typeof raw.promptCache === 'object'
      ? {
          ...EMPTY_PROMPT_CACHE,
          ...raw.promptCache,
          series: arrayOrEmpty<PromptCacheSeriesPoint>(raw.promptCache.series),
          breakdown: arrayOrEmpty<PromptCacheBreakdown>(raw.promptCache.breakdown),
          recent: arrayOrEmpty<PromptCacheSample>(raw.promptCache.recent),
        }
      : { ...EMPTY_PROMPT_CACHE, series: [], breakdown: [], recent: [] },
  };
}

function arrayOrEmpty<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function selectRange(range: RangeKey) {
  if (range === selectedRange.value || loading.value) return;
  selectedRange.value = range;
  selectedBucket.value = 'auto';
  rangeError.value = '';
  if (range !== 'custom') loadAnalytics();
}

async function loadAnalytics(forceRefresh = false) {
  if (!isAllStewards.value && !props.stewardId) {
    error.value = 'No Steward was chosen.';
    return;
  }

  rangeError.value = '';
  const query = new URLSearchParams({ range: selectedRange.value, bucket: selectedBucket.value });
  if (selectedRange.value === 'custom') {
    const from = new Date(customFrom.value);
    const to = new Date(customTo.value);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to) {
      rangeError.value = 'Choose a valid start time before the end time.';
      return;
    }
    if (to.getTime() > Date.now() + 60_000) {
      rangeError.value = 'The end time cannot be in the future.';
      return;
    }
    query.set('from', from.toISOString());
    query.set('to', to.toISOString());
  }
  if (forceRefresh) query.set('fresh', '1');
  window.clearTimeout(retryTimer);
  const generation = ++requestGeneration;
  requestController?.abort();
  const controller = new AbortController();
  requestController = controller;
  const startedAt = performance.now();
  loading.value = true;
  error.value = '';
  const endpoint = isAllStewards.value
    ? `/demiurge/analytics/all?${query}`
    : `/demiurge/analytics?stewardID=${encodeURIComponent(props.stewardId)}&${query}`;

  try {
    const response = await RequestGETFromKliveAPI(
      endpoint,
      false,
      false,
      forceRefresh ? { 'Cache-Control': 'no-cache' } : {},
      controller.signal,
    );
    if (generation !== requestGeneration) return;
    if (response.status === 202) {
      // Nothing built for this range yet: the server is on it. Another range's report must not stand in for it.
      building.value = true;
      if (analytics.value) { analytics.value = null; destroyCharts(); }
      scheduleRetry(4_000);
      return;
    }
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).trim();
      throw new Error(detail || `Request failed with HTTP ${response.status}.`);
    }
    const raw = await response.json();
    const payload = normalizePayload(raw);
    if (generation !== requestGeneration) return;
    // A stale report comes with a rebuild under way: show it now, fetch the fresh one when it is ready.
    building.value = raw?.rebuilding === true;
    if (building.value) scheduleRetry(5_000);
    analytics.value = payload;
    emit('loaded', payload);
    lastLoadMs.value = Math.max(1, Math.round(performance.now() - startedAt));
    // Let the payload paint before Chart.js builds every visualization on the main thread.
    loading.value = false;
    await nextTick();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (generation !== requestGeneration) return;
    renderCharts();
  } catch (cause: any) {
    if (generation !== requestGeneration) return;
    error.value = cause?.message ? String(cause.message) : 'The server did not send the figures.';
  } finally {
    if (generation === requestGeneration) {
      loading.value = false;
      if (requestController === controller) requestController = null;
    }
  }
}

function destroyCharts() {
  for (const chart of charts) chart.destroy();
  charts = [];
}

function renderCharts() {
  destroyCharts();
  if (!analytics.value) return;
  for (const p of [spendPanel.value, ...panels.value]) {
    const canvas = canvases[p.key];
    if (canvas) charts.push(p.draw(canvas));
  }
}

function numeric(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function hasNumericField(record: Record<string, unknown>, key: string) {
  return Object.prototype.hasOwnProperty.call(record, key) && Number.isFinite(Number(record[key]));
}

function dateValue(value: unknown) {
  const parsed = new Date(String(value ?? '')).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatMoney(value: unknown) {
  const amount = numeric(value);
  const maximumFractionDigits = Math.abs(amount) > 0 && Math.abs(amount) < 1 ? 4 : 2;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits,
  }).format(amount);
}

function formatCount(value: unknown) {
  const amount = numeric(value);
  if (Math.abs(amount) >= 1_000_000_000) return `${(amount / 1_000_000_000).toFixed(1)}B`;
  if (Math.abs(amount) >= 1_000_000) return `${(amount / 1_000_000).toFixed(1)}M`;
  if (Math.abs(amount) >= 10_000) return `${(amount / 1_000).toFixed(1)}K`;
  return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(amount);
}

function formatPct(value: unknown) {
  return `${numeric(value).toFixed(1)}%`;
}

function formatCompactDuration(value: unknown) {
  const milliseconds = numeric(value);
  if (milliseconds <= 0) return '—';
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  if (milliseconds < 60_000) return `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 1 : 0)} s`;
  return `${(milliseconds / 60_000).toFixed(1)} min`;
}

function formatLongDuration(value: unknown) {
  const milliseconds = Math.max(0, numeric(value));
  if (milliseconds <= 0) return '0 hours';
  const minutes = milliseconds / 60_000;
  if (minutes < 1) return '<1 minute';
  if (minutes < 60) return `${minutes.toFixed(minutes < 10 ? 1 : 0)} min`;
  const hours = minutes / 60;
  if (hours < 24) return `${hours.toFixed(hours < 10 ? 1 : 0)} hr`;
  const days = hours / 24;
  if (days < 60) return `${days.toFixed(days < 10 ? 1 : 0)} days`;
  if (days < 730) return `${(days / 30.44).toFixed(1)} months`;
  return `${(days / 365.25).toFixed(1)} years`;
}

function formatRunway(value: unknown) {
  const forecast = analytics.value?.budget;
  if (forecast && numeric(forecast.budgetUsd) > 0 && numeric(forecast.remainingUsd) <= 0) {
    return 'Budget exhausted';
  }
  const days = numeric(value);
  if (days <= 0) return 'No forecast';
  if (days < 1) return '<1 day';
  if (days < 30) return `${days.toFixed(days < 10 ? 1 : 0)} days`;
  if (days < 365) return `${(days / 30.44).toFixed(1)} months`;
  return `${(days / 365.25).toFixed(1)} years`;
}

function formatDate(value: unknown) {
  const date = new Date(String(value ?? ''));
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDateTime(value: unknown) {
  const date = new Date(String(value ?? ''));
  if (Number.isNaN(date.getTime())) return 'No activity';
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function padHour(hour: number) {
  return String(hour).padStart(2, '0');
}

watch(
  [() => props.stewardId, () => props.allStewards],
  () => {
    analytics.value = null;
    destroyCharts();
    loadAnalytics();
  },
);

onMounted(loadAnalytics);
onBeforeUnmount(() => {
  window.clearTimeout(retryTimer);
  requestGeneration += 1;
  requestController?.abort();
  requestController = null;
  destroyCharts();
});
</script>
