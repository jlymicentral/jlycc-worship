# EasyWorship first-run import prompt (0.7.1)

Reuse: folder finder, `convertEasyWorship` (songs only, its summary toast), Confirm popup, manual Import button unchanged.
Flow: startup -> `checkEasyWorship` (never answered + databases found) -> count real songs -> wait for setup popup/guide -> "EasyWorship found: N songs. Import?" Import / Not now.
Never over an output: `utils/askIdle.ts` (shared with the Claude Code prompt); not answered = next launch.
Safety: EasyWorship files are only copied; the copy (+ -wal/-journal) is read, then deleted. Same for manual EasyWorship import.
Re-import: show id = EasyWorship `song_uid`; an existing id is skipped; duplicate ids in one database count once.
Flag: `userData/easyworship-asked`. All songs already there = no question.
Limit: only the newest EasyWorship profile is imported (existing behaviour).
