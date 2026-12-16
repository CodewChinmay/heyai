# heyai

AI help for your terminal, in plain English. Bring your own API key:
Claude, OpenAI, Gemini or DeepSeek.

```bash
heyai --summary ls -la          # run a command, explain the output
heyai --explain "tar -xzvf a.tar.gz"   # explain a command and its options (never runs it)
ps aux | heyai --summary        # works with pipes
```

Folders, files, flags and warnings are highlighted in color. Set `NO_COLOR=1` to turn that off.

## Install

**Fedora, RHEL 9+, Rocky, Alma, Amazon Linux 2023**
```bash
sudo curl -o /etc/yum.repos.d/heyai.repo https://codewchinmay.github.io/heyai/heyai.repo
sudo dnf install heyai
```

**pip / pipx (any Linux or macOS with Python 3.8+)**
```bash
pipx install git+https://github.com/CodewChinmay/heyai
```

**From source**
```bash
git clone https://github.com/CodewChinmay/heyai && cd heyai
python3 heyai.py --help
```

## Setup

```bash
heyai init
```

It asks for a provider, a profile name (for example `neon` or `hydrogen`), a model
(press Enter for the default) and your API key (typed hidden). The key is tested
before it is saved. If you run heyai before setup, the wizard starts by itself.

## Profiles

```bash
heyai profiles                       # list
heyai use hydrogen                   # change the default
heyai --profile neon --summary "df -h"
heyai remove neon
```

Environment variables `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` and
`DEEPSEEK_API_KEY` also work with no setup. Other options: `HEYAI_MODEL`,
`HEYAI_BASE_URL` (OpenAI-compatible servers), `HEYAI_DEBUG=1` (timing).

## Privacy and safety

- Command output is sent to the AI provider you choose.
- Secret masking is best effort. Do not run heyai on commands that print secrets.
- `--summary` executes the command you give it, exactly like your shell would.
- `--explain` never runs the command.
- Keys are stored in `~/.heyai/config.json` with owner-only permissions.

## License

MIT
