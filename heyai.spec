Name:           heyai
Version:        1.3.0
Release:        1%{?dist}
Summary:        Plain-English AI help for terminal commands
License:        MIT
URL:            https://github.com/CodewChinmay/heyai
Source0:        %{url}/archive/refs/tags/v%{version}.tar.gz
BuildArch:      noarch
BuildRequires:  python3
Requires:       python3 >= 3.8

%description
heyai runs a shell command and uses an AI provider (Claude, OpenAI, Gemini
or DeepSeek, using your own API key) to explain the output in plain English.
It can also explain what a command and its options do, without running it.

%prep
%autosetup

%build

%install
install -Dm755 heyai.py %{buildroot}%{_bindir}/heyai
sed -i '1s|^#!.*|#!/usr/bin/python3|' %{buildroot}%{_bindir}/heyai
install -Dm644 man/heyai.1 %{buildroot}%{_mandir}/man1/heyai.1

%check
python3 -m py_compile heyai.py
test "$(python3 heyai.py --version)" = "%{version}"

%post
echo "heyai installed. Run: heyai init   (connect your AI provider)"

%files
%license LICENSE
%doc README.md
%{_bindir}/heyai
%{_mandir}/man1/heyai.1*

%changelog
* Wed Dec 16 2026 Chinmay <ingalechinmay318@gmail.com> - 1.3.0-1
- Python version: --summary and --explain, colored output, streaming
