#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const VERSION = "1.1.0";
const DIR = path.join(os.homedir(), ".heyai");
const CFG = path.join(DIR, "config.json");

const PROVIDERS = {
  claude:   { label: "Claude (Anthropic)", env: "ANTHROPIC_API_KEY", model: "claude-haiku-5-5", type: "claude" },
  openai:   { label: "OpenAI",             env: "OPENAI_API_KEY",    model: "gpt-4o-mini",      type: "openai", url: "https://api.openai.com/v1/chat/completions" },
  gemini:   { label: "Google Gemini",      env: "GEMINI_API_KEY",    model: "gemini-2.5-flash", type: "gemini" },
  deepseek: { label: "DeepSeek",           env: "DEEPSEEK_API_KEY",  model: "deepseek-chat",    type: "openai", url: "https://api.deepseek.com/chat/completions" },
};

// ---------- config ----------
function loadCfg() {
  let c;
  try { c = JSON.parse(fs.readFileSync(CFG, "utf8")); } catch { return { default: null, profiles: {} }; }
  if (c.provider && c.key && !c.profiles) { // migrate old single-key format
    c = { default: "default", profiles: { default: { provider: c.provider, key: c.key, model: PROVIDERS[c.provider]?.model } } };
  }
  return { default: c.default || null, profiles: c.profiles || {} };
}
function saveCfg(c) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CFG, JSON.stringify(c, null, 2), { mode: 0o600 });
  fs.chmodSync(CFG, 0o600);
}
const tail = (k) => "…" + k.slice(-4);

// ---------- prompts ----------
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
      for (const c of chunk) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false); stdin.pause(); stdin.off("data", onData);
          process.stdout.write("\n");
          return res(buf.trim());
        }
        if (c === "\u0003") { process.stdout.write("\n"); process.exit(130); }
        if (c === "\u007f" || c === "\b") buf = buf.slice(0, -1);
        else buf += c;
      }
    };
    stdin.on("data", onData);
  });
}

// ---------- AI call ----------
async function ask({ provider, key, model }, prompt) {
  const P = PROVIDERS[provider];
  let url, headers = { "content-type": "application/json" }, body, pick;
  if (P.type === "claude") {
    url = "https://api.anthropic.com/v1/messages";
    headers["x-api-key"] = key; headers["anthropic-version"] = "2023-06-01";
    body = { model, max_tokens: 600, messages: [{ role: "user", content: prompt }] };
    pick = (d) => d.content[0].text;
  } else if (P.type === "gemini") {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    headers["x-goog-api-key"] = key;
    body = { contents: [{ parts: [{ text: prompt }] }] };
    pick = (d) => d.candidates[0].content.parts[0].text;
  } else {
    url = P.url;
    headers.authorization = `Bearer ${key}`;
    body = { model, messages: [{ role: "user", content: prompt }] };
    pick = (d) => d.choices[0].message.content;
  }
  let res;
try {
  res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
} catch (e) {
  if (e.name === "TimeoutError") throw new Error("Timed out after 30s. Check your network or model name.");
  throw new Error(`Network error: ${e.cause?.code || e.message}`);
}
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || data.message || `HTTP ${res.status}`);
  return pick(data);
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
    process.stdin.on("data", (c) => (d += c));
    process.stdin.on("end", () => res(d));
  });
}
const help = () => console.log(`heyai ${VERSION} - plain-English AI summaries of command output

Usage:
  heyai init                      Interactive setup (provider, profile name, key)
  heyai --summary <command>       Run a command and explain its output
  <command> | heyai --summary     Explain piped output
  heyai --profile <name> ...      Use a specific profile for this run
  heyai profiles                  List saved profiles
  heyai use <name>                Set the default profile
  heyai remove <name>             Delete a profile
  heyai --version | --help

Providers: ${Object.keys(PROVIDERS).join(", ")}
Env: HEYAI_PROFILE, HEYAI_MODEL`);

// ---------- main ----------
const args = process.argv.slice(2);
const sub = args[0];

if (!sub || sub === "--help" || sub === "-h" || sub === "help") { help(); process.exit(0); }
if (sub === "--version" || sub === "-v") { console.log(VERSION); process.exit(0); }
if (sub === "init" || sub === "config") { await wizard(); process.exit(0); }

if (sub === "profiles") {
  const c = loadCfg();
  const n = Object.keys(c.profiles);
  if (!n.length) { console.log("No profiles. Run: heyai init"); process.exit(0); }
  for (const k of n) {
    const p = c.profiles[k];
    console.log(`${k === c.default ? "*" : " "} ${k}  ${p.provider}  ${p.model}  key ${tail(p.key)}`);
  }
  process.exit(0);
}
if (sub === "use" || sub === "remove") {
  const c = loadCfg(), name = args[1];
  if (!name || !c.profiles[name]) { console.error(`No such profile: ${name || "(none given)"}`); process.exit(1); }
  if (sub === "use") c.default = name;
  else { delete c.profiles[name]; if (c.default === name) c.default = Object.keys(c.profiles)[0] || null; }
  saveCfg(c);
  console.log(sub === "use" ? `Default profile: ${name}` : `Removed: ${name}`);
  process.exit(0);
}

let profileFlag;
const pi = args.indexOf("--profile");
if (pi !== -1) { profileFlag = args[pi + 1]; args.splice(pi, 2); }

const [flag, ...cmd] = args;
if (flag !== "--summary") { help(); process.exit(1); }

// resolve profile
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

// get command + output
let command, output;
if (cmd.length) {
  command = cmd.join(" ");
  const r = spawnSync(command, { shell: true, encoding: "utf8" });
  output = ((r.stdout || "") + (r.stderr || "")).slice(0, 8000);
  console.log(output);
} else if (!process.stdin.isTTY) {
  command = "(piped input)";
  output = (await readStdin()).slice(0, 8000);
  console.log(output);
} else { help(); process.exit(1); }

try {
  const text = await ask({ ...active, model },
    `Command: ${command}\n\nOutput:\n${mask(output)}\n\nExplain in simple plain English what this output shows. Keep it short and point out anything unusual.`);
  console.log(`\n--- AI Summary (${active.provider}${wanted ? ", " + wanted : ""}) ---\n${text}`);
} catch (e) { console.error("AI error:", e.message); process.exit(1); }
