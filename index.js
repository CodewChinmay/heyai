#!/usr/bin/env node
import dns from "node:dns";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

dns.setDefaultResultOrder("ipv4first");

const VERSION = "1.3.0";
const DIR = path.join(os.homedir(), ".heyai");
const CFG = path.join(DIR, "config.json");

const PROVIDERS = {
  claude:   { label: "Claude (Anthropic)", env: "ANTHROPIC_API_KEY", model: "claude-haiku-5-5",      type: "claude" },
  openai:   { label: "OpenAI",             env: "OPENAI_API_KEY",    model: "gpt-4o-mini",           type: "openai", url: "https://api.openai.com/v1/chat/completions" },
  gemini:   { label: "Google Gemini",      env: "GEMINI_API_KEY",    model: "gemini-3.5-flash-lite", type: "gemini" },
  deepseek: { label: "DeepSeek",           env: "DEEPSEEK_API_KEY",  model: "deepseek-chat",         type: "openai", url: "https://api.deepseek.com/chat/completions" },
};

// ---- render ----
const COLOR = !process.env.NO_COLOR && (process.stdout.isTTY || process.env.FORCE_COLOR);
const c = (code, s) => (COLOR ? `\x1b[${code}m${s}\x1b[0m` : s);
const inline = (s) => s
  .replace(/\*\*(.+?)\*\*/g, (_, t) => c("1;97", t))
  .replace(/`([^`]+)`/g, (_, t) => c("36", t));
function renderLine(raw) {
  const line = raw.replace(/\s+$/, "");
  if (!line.trim()) return null;
  let m;
  if ((m = line.match(/^[\s*#]*SUMMARY[\s:*]*(.*)$/i)))
    return `${c("1;36", "▌ Summary")}\n  ${inline(m[1])}`;
  if (line.match(/^[\s*#]*DETAILS[\s:*]*$/i))
    return `\n${c("1;32", "▌ Details")}`;
  if ((m = line.match(/^[\s*#]*ATTENTION[\s:*]*(.*)$/i))) {
    const t = m[1].trim();
    const ok = !t || /^(nothing|none|no issues|all good)/i.test(t);
    return `\n${c("1;33", "▌ Attention")}\n  ` + (ok ? c("32", "✔ Nothing unusual") : c("33", "⚠ ") + inline(t));
  }
  if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) return `  ${c("32", "•")} ${inline(m[1])}`;
  return `  ${inline(line.trim())}`;
}
// ---- end render ----

// ---------- config ----------
function loadCfg() {
  let cf;
  try { cf = JSON.parse(fs.readFileSync(CFG, "utf8")); } catch { return { default: null, profiles: {} }; }
  if (cf.provider && cf.key && !cf.profiles) {
    cf = { default: "default", profiles: { default: { provider: cf.provider, key: cf.key, model: PROVIDERS[cf.provider]?.model } } };
  }
  return { default: cf.default || null, profiles: cf.profiles || {} };
}
function saveCfg(cf) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CFG, JSON.stringify(cf, null, 2), { mode: 0o600 });
  fs.chmodSync(CFG, 0o600);
}
const tail = (k) => "…" + k.slice(-4);

// ---------- prompts ---------- // 

// ---------- explain prompt ----------
function explainPrompt(command) {
  return `Command: ${command}

Explain this command for a beginner in simple, correct English. Do NOT run it. Reply in EXACTLY this format, with no markdown headings and no extra text:
SUMMARY: <five clear sentence about what this command does>
DETAILS:
- <short point about what it does, max 12 words>
- <short point about a common option/flag, max 12 words>
- <short point about when you'd use it, max 12 words>
(3 to 5 points. Wrap command names and flags in backticks.)
ATTENTION: <one short line about a risky/destructive option or gotcha, or exactly "Nothing unusual">`;
}





function question(q) {
  return new Promise((res) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(q, (a) => { rl.close(); res(a.trim()); });
  });
}
function hidden(q) {
  return new Promise((res) => {
    const stdin = process.stdin;
    process.stdout.write(q);
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    let buf = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false); stdin.pause(); stdin.off("data", onData);
          process.stdout.write("\n");
          return res(buf.trim());
        }
        if (ch === "\u0003") { process.stdout.write("\n"); process.exit(130); }
        if (ch === "\u007f" || ch === "\b") buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    stdin.on("data", onData);
  });
}

// ---------- AI call (streaming) ----------
async function ask({ provider, key, model }, prompt, onToken) {
  const P = PROVIDERS[provider];
  let url, headers = { "content-type": "application/json" }, body, extract;
  if (P.type === "claude") {
    url = "https://api.anthropic.com/v1/messages";
    headers["x-api-key"] = key; headers["anthropic-version"] = "2023-06-01";
    body = { model, max_tokens: 500, stream: true, messages: [{ role: "user", content: prompt }] };
    extract = (j) => (j.type === "content_block_delta" ? j.delta?.text : "");
  } else if (P.type === "gemini") {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;
    headers["x-goog-api-key"] = key;
    body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 500 } };
    extract = (j) => j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  } else {
    url = P.url;
    headers.authorization = `Bearer ${key}`;
    body = { model, max_tokens: 500, stream: true, messages: [{ role: "user", content: prompt }] };
    extract = (j) => j.choices?.[0]?.delta?.content || "";
  }

  let res;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    } catch (e) {
      if (e.name === "TimeoutError") throw new Error("Timed out after 30s. Check your network or model name.");
      throw new Error(`Network error: ${e.cause?.code || e.message}`);
    }
    if ((res.status === 503 || res.status === 429) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * attempt));
      continue;
    }
    break;
  }
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error?.message || d.message || `HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", full = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const d = line.slice(5).trim();
      if (!d || d === "[DONE]") continue;
      try {
        const t = extract(JSON.parse(d));
        if (t) { full += t; onToken?.(t); }
      } catch {}
    }
  }
  return full;
}

const mask = (t) => t
  .replace(/(api[_-]?key|token|secret|password|passwd)(\s*[=:]\s*)\S+/gi, "$1$2[HIDDEN]")
  .replace(/\b(sk-[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})\b/g, "[HIDDEN]");

// ---------- setup wizard ----------
async function wizard() {
  if (!process.stdin.isTTY) {
    console.error("Setup needs an interactive terminal. Run: heyai init");
    process.exit(1);
  }
  const cfg = loadCfg();
  const names = Object.keys(PROVIDERS);
  console.log("\n  heyai setup\n  -----------");
  names.forEach((n, i) => console.log(`  ${i + 1}) ${PROVIDERS[n].label}`));

  let provider;
  while (!provider) {
    const a = (await question(`\nChoose provider [1-${names.length}]: `)).toLowerCase();
    provider = names[Number(a) - 1] || (PROVIDERS[a] ? a : null);
    if (!provider) console.log("Invalid choice.");
  }
  const P = PROVIDERS[provider];

  let name;
  while (!name) {
    const a = (await question(`Profile name, e.g. neon, hydrogen [${provider}]: `)) || provider;
    if (/^[a-z0-9_-]{1,32}$/i.test(a)) name = a.toLowerCase();
    else console.log("Use letters, numbers, - or _ only.");
  }
  if (cfg.profiles[name]) {
    const o = await question(`Profile "${name}" exists. Overwrite? [y/N]: `);
    if (!/^y/i.test(o)) process.exit(0);
  }

  const model = (await question(`Model [${P.model}]: `)) || P.model;
  const key = await hidden(`${P.label} API key (hidden): `);
  if (!key) { console.error("No key entered."); process.exit(1); }

  process.stdout.write("Connecting... ");
  try {
    await ask({ provider, key, model }, "Reply with the single word OK.");
    console.log("connected.");
  } catch (e) {
    console.log("failed.");
    console.error(`  ${e.message}`);
    const s = await question("Save anyway? [y/N]: ");
    if (!/^y/i.test(s)) process.exit(1);
  }

  cfg.profiles[name] = { provider, key, model };
  if (!cfg.default || (await question(`Make "${name}" your default? [Y/n]: `)).toLowerCase() !== "n") cfg.default = name;
  saveCfg(cfg);
  console.log(`\nSaved profile "${name}" (${P.label}, ${model}).`);
  console.log(`Try:  heyai --summary ls -la\n`);
}

// ---------- helpers ----------
function readStdin() {
  return new Promise((res) => {
    let d = ""; process.stdin.setEncoding("utf8");
    process.stdin.on("data", (x) => (d += x));
    process.stdin.on("end", () => res(d));
  });
}
const help = () => console.log(`heyai ${VERSION} - plain-English AI summaries of command output

Usage:
  heyai init                      Interactive setup (provider, profile name, key)
  heyai --summary <command>       Run a command and explain its output
  <command> | heyai --summary     Explain piped output
  heyai --explain <command>       Explain what a command does (not run it)
  heyai --profile <name> ...      Use a specific profile for this run
  heyai profiles                  List saved profiles
  heyai use <name>                Set the default profile
  heyai remove <name>             Delete a profile
  heyai --version | --help

Providers: ${Object.keys(PROVIDERS).join(", ")}
Env: HEYAI_PROFILE, HEYAI_MODEL, NO_COLOR`);

// ---------- main ----------
const args = process.argv.slice(2);
const sub = args[0];

if (!sub || sub === "--help" || sub === "-h" || sub === "help") { help(); process.exit(0); }
if (sub === "--version" || sub === "-v") { console.log(VERSION); process.exit(0); }
if (sub === "init" || sub === "config") { await wizard(); process.exit(0); }

if (sub === "profiles") {
  const cf = loadCfg();
  const n = Object.keys(cf.profiles);
  if (!n.length) { console.log("No profiles. Run: heyai init"); process.exit(0); }
  for (const k of n) {
    const p = cf.profiles[k];
    console.log(`${k === cf.default ? "*" : " "} ${k}  ${p.provider}  ${p.model}  key ${tail(p.key)}`);
  }
  process.exit(0);
}
if (sub === "use" || sub === "remove") {
  const cf = loadCfg(), name = args[1];
  if (!name || !cf.profiles[name]) { console.error(`No such profile: ${name || "(none given)"}`); process.exit(1); }
  if (sub === "use") cf.default = name;
  else { delete cf.profiles[name]; if (cf.default === name) cf.default = Object.keys(cf.profiles)[0] || null; }
  saveCfg(cf);
  console.log(sub === "use" ? `Default profile: ${name}` : `Removed: ${name}`);
  process.exit(0);
}

let profileFlag;
const pi = args.indexOf("--profile");
if (pi !== -1) { profileFlag = args[pi + 1]; args.splice(pi, 2); }

const [flag, ...cmd] = args;
if (flag !== "--summary" && flag !== "--explain") { help(); process.exit(1); }

let cfg = loadCfg();
let active;
const wanted = profileFlag || process.env.HEYAI_PROFILE || cfg.default;
if (wanted) {
  active = cfg.profiles[wanted];
  if (!active) { console.error(`Profile "${wanted}" not found. Run: heyai profiles`); process.exit(1); }
} else {
  const envProvider = Object.keys(PROVIDERS).find((p) => process.env[PROVIDERS[p].env]);
  if (envProvider) {
    active = { provider: envProvider, key: process.env[PROVIDERS[envProvider].env], model: PROVIDERS[envProvider].model };
  } else if (process.stdin.isTTY) {
    console.log("Welcome to heyai. Let's connect an AI provider first.");
    await wizard();
    cfg = loadCfg();
    active = cfg.profiles[cfg.default];
  } else {
    console.error("Not configured. Run: heyai init");
    process.exit(1);
  }
}
const model = process.env.HEYAI_MODEL || active.model || PROVIDERS[active.provider].model;

let command, output;
const isExplain = flag === "--explain";

if (isExplain) {
  if (!cmd.length) {
    console.error("Usage: heyai --explain <command>");
    process.exit(1);
  }
  command = cmd.join(" ");
} else if (cmd.length) {
  command = cmd.join(" ");
  const r = spawnSync(command, { shell: true, encoding: "utf8" });
  output = ((r.stdout || "") + (r.stderr || "")).slice(0, 4000);
  console.log(output);
} else if (!process.stdin.isTTY) {
  command = "(piped input)";
  output = (await readStdin()).slice(0, 4000);
  console.log(output);
} else { help(); process.exit(1); }

const PROMPT = isExplain
  ? explainPrompt(command)
  : `Command: ${command}

Output:
${mask(output)}

Explain this output for a beginner in simple, correct English. Reply in EXACTLY this format, with no markdown headings and no extra text:
SUMMARY: <one clear sentence>
DETAILS:
- <short point, max 12 words>
- <short point, max 12 words>
(3 to 5 points. Wrap file names, commands and values in backticks.)
ATTENTION: <one short line about anything unusual, risky or failing, or exactly "Nothing unusual">`;

try {
  console.log(`${c("1;35", "✦ AI Summary")} ${c("2", `(${active.provider}${wanted ? " · " + wanted : ""})`)}\n`);
  let pending = "";
  const flush = (final) => {
    let i;
    while ((i = pending.indexOf("\n")) >= 0) {
      const out = renderLine(pending.slice(0, i));
      pending = pending.slice(i + 1);
      if (out !== null) console.log(out);
    }
    if (final && pending.trim()) { console.log(renderLine(pending)); pending = ""; }
  };
  await ask({ ...active, model }, PROMPT, (t) => { pending += t; flush(false); });
  flush(true);
  console.log();
} catch (e) { console.error("\nAI error:", e.message); process.exit(1); }