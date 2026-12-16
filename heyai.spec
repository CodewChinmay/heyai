Name:           heyai
Version:        1.0.0
Release:        1%{?dist}
Summary:        Plain-English AI summaries of terminal command output
License:        MIT
URL:            https://github.com/CodewChinmay/heyai
Source0:        %{url}/archive/refs/tags/v%{version}.tar.gz
BuildArch:      noarch
Requires:       nodejs >= 18

%description
heyai runs a shell command and uses an AI provider (Claude, Gemini or
OpenAI, using your own API key) to explain the output in plain English.

%prep
%autosetup

%build

%install
install -Dm644 index.js %{buildroot}%{_datadir}/heyai/index.mjs
install -d %{buildroot}%{_bindir}
cat > %{buildroot}%{_bindir}/heyai <<'LAUNCH'
#!/bin/sh
exec node /usr/share/heyai/index.mjs "$@"
LAUNCH
chmod 755 %{buildroot}%{_bindir}/heyai

%files
%license LICENSE
%doc README.md
%{_bindir}/heyai
%{_datadir}/heyai/

%post
echo "heyai installed. Run: heyai init   (connect your AI provider)"

%changelog
* Wed Dec 16 2026 Chinmay <ingalechinmay318@gmail.com> - 1.0.0-1
- Initial package
