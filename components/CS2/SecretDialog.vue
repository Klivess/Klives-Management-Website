<template>
  <CS2Dialog :open="open" title="Let the bot send sold items" sub="It then sends the Steam trade and confirms it itself, inside CSFloat's two hours." icon="key" testid="cs2x-secret-dialog" @close="close">
    <label
      class="cs2x-drop" :data-over="over || undefined" :data-ready="Boolean(fromFile) || undefined" data-testid="secret-drop"
      @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="onDrop"
    >
      <input type="file" accept=".maFile,.mafile,.NEW,.new,.json,.txt" class="cs2x-drop__input" data-testid="secret-file" @change="onPick">
      <CS2Icon :name="fromFile ? 'check-circle' : 'key'" />
      <span v-if="fromFile"><b>{{ fromFile.name }}</b>{{ fromFile.steamId ? `Steam account ${fromFile.steamId}` : 'The identity secret is in it' }}</span>
      <span v-else><b>Drop your .maFile here</b>or click to choose it</span>
    </label>
    <label class="cs2x-field">Or paste the identity_secret
      <input
        v-model="pasted" class="cs2x-input cs2x-input--secret" autocomplete="off" autocapitalize="off" spellcheck="false" data-1p-ignore data-lpignore="true"
        placeholder="28 characters, ending in =" data-autofocus data-testid="secret-paste" @input="onType" @keydown.enter.prevent="submit"
      >
    </label>
    <p v-if="problem" class="cs2x-note" style="color: var(--x-crit)" role="alert" data-testid="secret-problem">{{ problem }}</p>
    <p class="cs2x-note">The file is read here in your browser. Only the identity secret and the Steam ID are sent. The server tries the secret on Steam before keeping it. It is kept encrypted, can only be used to confirm trades, and can't be read back, not even by you. You get a Discord message whenever it changes and for every trade it confirms.</p>

    <details class="cs2x-more" data-testid="secret-how">
      <summary>I don't have that file yet</summary>
      <p class="cs2x-note">The Steam app never shows this secret, so the authenticator has to be added again while ArchiSteamFarm listens in. Your phone keeps making codes and approving, exactly as now.</p>
      <p class="cs2x-note"><b>It costs 15 days without trades or Market sales:</b> Steam blocks them after an authenticator is removed. So start only when nothing is on its way to you or a buyer, and first do this:</p>
      <ul class="cs2x-list">
        <li>Set your CSFloat account to away. Your listings are then hidden, and the bot waits with new ones.</li>
        <li>In this page's settings, switch off “Buy automatically” and “Allow Steam exit”.</li>
      </ul>
      <p class="cs2x-note"><b>Then, on your own PC (not on the server):</b></p>
      <ol class="cs2x-list" data-testid="secret-steps">
        <li>Download <code>ASF-win-x64.zip</code> from <a href="https://github.com/JustArchiNET/ArchiSteamFarm/releases/latest" target="_blank" rel="noopener">ArchiSteamFarm's releases page</a>, and from nowhere else, and unpack it.</li>
        <li>Save <a :href="ASF_CONFIG" download="Main.json" data-testid="secret-config">Main.json</a> in its <code>config</code> folder.</li>
        <li>Start <code>ArchiSteamFarm.exe</code> and log in with your Steam name and password; it doesn't store them. If it doesn't start, install <a href="https://aka.ms/vc14/vc_redist.x64.exe" target="_blank" rel="noopener">Microsoft's Visual C++ package</a> first. Your Steam account should have a phone number.</li>
        <li>In the Steam app on your phone, remove the authenticator. The 15 days start here.</li>
        <li>In ArchiSteamFarm press <b>c</b>, enter <code>2fainit Main</code>, and ignore the code Steam sends you for this.</li>
        <li>In the Steam app, add the authenticator again and write down the recovery code. When it works, wait for the next code it shows, press <b>c</b> in ArchiSteamFarm and enter <code>2fafinalized Main</code> followed by that code.</li>
        <li>Drop <code>config\Main.maFile.NEW</code> into the box above.</li>
        <li>Move that file somewhere safe that isn't the server, such as a USB stick or a password manager. Then close ArchiSteamFarm and delete its folder.</li>
      </ol>
      <p class="cs2x-note">If a step looks different, follow <a href="https://github.com/JustArchiNET/ArchiSteamFarm/wiki/Two-factor-authentication" target="_blank" rel="noopener">ArchiSteamFarm's own guide</a> (“Joint authenticator”). The bot may ask you to approve a Steam login afterwards. After the 15 days, undo the first two points. Moving the Steam app to a new phone later means doing all this again.</p>
      <p class="cs2x-note"><b>What you give up:</b> your phone is no longer the only thing that can confirm a trade. Nobody can read the secret on this page, but someone who takes over the whole server could use it, and so could anyone who gets that file.</p>
    </details>
    <template #actions>
      <button class="cs2x-btn cs2x-btn--ghost" @click="close">Cancel</button>
      <button class="cs2x-btn cs2x-btn--primary" :disabled="busy || !ready" data-testid="secret-save" @click="submit"><CS2Icon :name="busy ? 'refresh' : 'check'" :class="{ 'cs2x-spin': busy }" />{{ busy ? 'Trying it on Steam' : 'Test and save' }}</button>
    </template>
  </CS2Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import CS2Dialog from '~/components/CS2/Dialog.vue';
import CS2Icon from '~/components/CS2/Icon.vue';
import { readAuthenticator, type Cs2AuthenticatorSecret } from '~/scripts/cs2Authenticator';

/** ArchiSteamFarm asks for the login name and password itself when they aren't in here; 1 keeps it from farming cards. */
const ASF_CONFIG = `data:application/json,${encodeURIComponent('{"Enabled": true, "FarmingPreferences": 1}')}`;

/** Hands the Steam identity secret to the bot. Nothing entered here outlives the dialog. */
const props = defineProps<{ open: boolean; busy: boolean; save: (secret: string, steamId: string | null) => Promise<{ ok: boolean; message: string } | null> }>();
const emit = defineEmits<{ close: [] }>();

const pasted = ref('');
const fromFile = ref<(Cs2AuthenticatorSecret & { name: string }) | null>(null);
const problem = ref('');
const over = ref(false);
const ready = computed(() => Boolean(fromFile.value || pasted.value.trim()));

function clear() {
  pasted.value = '';
  fromFile.value = null;
  problem.value = '';
  over.value = false;
}
watch(() => props.open, (open) => { if (!open) clear(); });

function close() {
  if (!props.busy) emit('close');
}

function onType() {
  fromFile.value = null;
  problem.value = '';
}

async function read(file: File | undefined) {
  if (!file) return;
  clear();
  if (file.size > 100_000) { problem.value = 'That file is too large to be an authenticator file.'; return; }
  let text: string;
  try { text = await file.text(); } catch { problem.value = "Your browser couldn't read that file."; return; }
  const reading = readAuthenticator(text);
  if ('problem' in reading) problem.value = reading.problem;
  else fromFile.value = { ...reading, name: file.name };
}

function onDrop(event: DragEvent) {
  over.value = false;
  read(event.dataTransfer?.files[0]);
}

function onPick(event: Event) {
  const input = event.target as HTMLInputElement;
  read(input.files?.[0]);
  input.value = ''; // so that the same file can be chosen again after decrypting it
}

async function submit() {
  if (props.busy || !ready.value) return;
  const reading = fromFile.value ?? readAuthenticator(pasted.value);
  if ('problem' in reading) { problem.value = reading.problem; return; }
  problem.value = '';
  const result = await props.save(reading.secret, reading.steamId);
  if (!result) return;
  if (result.ok) emit('close');
  else problem.value = result.message;
}
</script>
