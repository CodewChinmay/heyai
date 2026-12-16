# heyai

Run any terminal command and get a plain-English explanation of its output.
Bring your own API key: Claude, Gemini or OpenAI.

```bash
heyai --summary ls -la
heyai --provider gemini --summary "df -h"
```

## Install

**npm**
```bash
npm i -g heyai
```

**dnf / yum (Fedora, RHEL, Rocky, Alma, Amazon Linux)**
```bash
sudo curl -o /etc/yum.repos.d/heyai.repo https://CodewChinmay.github.io/heyai/heyai.repo
sudo dnf install heyai
```

## Setup

After installing, run the setup wizard once:

```bash
heyai init
```

It asks for:
1. **Provider**: Claude, OpenAI, Gemini or DeepSeek
2. **Profile name**: any label you like, e.g. `neon` or `hydrogen`
3. **Model**: press Enter for the default
4. **API key**: typed hidden, then tested live before saving

If you run `heyai --summary ...` before setup, the wizard starts automatically.

## Profiles

Keep several providers or keys and switch between them:

```bash
heyai profiles                       # list
heyai use hydrogen                   # change default
heyai --profile neon --summary "df -h"
heyai remove neon
```

Env vars `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY` work with no setup. `HEYAI_MODEL` overrides the model.

Pipes work too: `ps aux | heyai --summary`

## Privacy and safety

- The command output is sent to the AI provider you choose.
- Secret masking is best-effort. Do not run it on commands that print secrets.
- heyai executes the command you give it, exactly like your shell would.
- Your key is stored in `~/.heyai/config.json` with owner-only permissions.

## License

MIT
