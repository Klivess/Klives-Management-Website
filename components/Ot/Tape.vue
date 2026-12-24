<template>
    <div v-if="items.length || waiting" class="ot-tape" role="marquee" aria-label="Ticker tape">
        <div v-if="items.length" class="track">
            <span v-for="(q, i) in [...items, ...items]" :key="`${q.Symbol}-${i}`" class="item" @click="open(q.Symbol)">
                <span class="s">{{ label(q) }}</span>
                <span class="p">{{ fmtPrice(q.Price) }}</span>
                <span :class="tone(q.ChangePct)">{{ fmtChg(q.ChangePct) }}</span>
            </span>
        </div>
    </div>
</template>

<script lang="ts">
import { shallowRef } from 'vue';
import type { QuoteRow } from '~/composables/useTerminal';

/**
 * The rows drawn last. Each OmniTrader page has a tape of its own, so without them the bar went and came back on
 * every page change and moved the page twice. For this drawing only: a price is never to be read from here.
 */
const last = shallowRef<{ symbols: string; rows: QuoteRow[]; at: number } | null>(null);
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { fmtChg, fmtPrice, shortSymbol, tGet, tone, useTicker } from '~/composables/useTerminal';

const props = withDefaults(defineProps<{ symbols: string[] }>(), {});
const router = useRouter();
const REFRESH_MS = 20000;
const key = () => props.symbols.join(',');
const kept = last.value && last.value.symbols === key() && Date.now() - last.value.at < REFRESH_MS ? last.value.rows : null;
const items = ref<QuoteRow[]>(kept ?? []);
/** No answer yet: the bar keeps its place, empty. Afterwards a tape with nothing to show takes none. */
const answered = ref(kept !== null);
const waiting = computed(() => !answered.value && props.symbols.length > 0);

const label = (q: QuoteRow) => shortSymbol(q.Symbol).replace(/USDT$/, '');

useTicker(async () => {
    if (!props.symbols.length) return;
    const symbols = key();
    try {
        items.value = (await tGet<QuoteRow[]>('/terminal/quotes', { symbols })).filter(q => q.Price);
        last.value = { symbols, rows: items.value, at: Date.now() };
    } catch { /* the tape is decoration; keep the last good set */ }
    finally { answered.value = true; }
}, REFRESH_MS);

function open(symbol: string) { void router.push(`/omnitrader/instrument?symbol=${encodeURIComponent(symbol)}`); }
</script>
