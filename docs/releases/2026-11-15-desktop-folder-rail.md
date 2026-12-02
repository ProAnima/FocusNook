# 0.1.20: restore the external Windows folder rail

The owner reported that desktop folders had moved inside the main card.
History before `bb1fa8d` places the rail outside the card with a negative
offset, on a transparent desktop margin. The compact-layout change removed
that margin and introduced 54px padding inside notes.

`styles/notes/desktop-rail.css` restores a 56px transparent gutter on the
selected side only while notes are mounted. The existing monitor-position
logic still chooses left/right. The rail's negative offset includes the
body padding, including its 320px breakpoint. Note content has no internal
folder padding. Hover labels and the creation form open towards the card.
The other tabs, settings, Zen Mode and mobile layout do not reserve a gutter.
No application commands, data or sync contracts changed.

Verification:

- Frontend gates pass: TypeScript, ESLint, 262 tests and production build;
  existing snapshots are unchanged. This change adds CSS, not runtime logic.
- Browser preview at 390×610: card x=56/width=334; rail x=1/width=46,
  entirely outside the card. At 280×320, folder controls and the creation
  form remain visible; switching to Day restores the full 280px card.
- Mobile preview at 390×760 retains a full-width card and static folder
  control. Physical Android acceptance is not claimed; its 0.1.19 sync APK
  remains the latest supplied Android artifact.
- Native Windows release build passed without compiler warnings; rustfmt
  check also passes. The signed installer and local candidate were verified
  with the canonical updater public key. Installer:
  `FocusNook_0.1.20_x64-setup.exe`, 5,577,506 bytes, SHA-256
  `3b6a446a7655d9155f13226fbe726eea156509f02e731c32cd725e1176842ca2`.
  No update offer was published.
- Native `/P /UPDATE /R` upgraded the existing Windows app from 0.1.19 to
  0.1.20. Installed ProductVersion/FileVersion are 0.1.20; the profile
  registry hash matches the pre-update copy. The live app shows the rail
  on a transparent field outside the card. Its external plus button opens
  the folder form and Cancel closes it without creating data. Moving the
  window across the monitor midpoint switches the rail to the opposite
  side; both sides were observed. The window was returned to its previous
  area with Notes open. This verifies native rendering, not merely Vite.
- A protected pre-update copy of the local app data was retained outside
  the repository. No accounts or user content were removed.
