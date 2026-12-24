# Phot(γ)n user guide

## Install
Run `Photon-Setup-<version>.exe`. The installer is not code signed, so Windows SmartScreen may warn: choose **More info → Run anyway**, only for a file you built or trust.

## First run
1. Open **Providers** and add an API key, or use a local Ollama model.
2. Pick a model and send a message.
3. Keep the approval mode on **Ask for risky** until you know how the agent behaves.

## Dashboard
Shows requests, tokens, errors and estimated cost. Set daily, chat or key budgets there.

## Known limitations
- Updates: the installed app checks GitHub Releases when it starts and asks before it downloads or installs a new version.
- Unsigned installer.
- Costs are estimates and only priced models count.
- An exhausted free-tier key is retried on later requests.
