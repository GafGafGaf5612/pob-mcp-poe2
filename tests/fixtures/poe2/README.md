# PoE2 import fixtures

`import-code.txt` is a real PoE2 Path of Building export code, used by
`tests/poe2/import-code.mjs` and `tests/poe2/import-pobb.mjs`.

- Source: <https://poe.ninja/poe2/builds/forbiddenrites/character/heygyus-0416/ResurrectForbidden>
- League: Forbidden Rites
- Fetched: 2026-11-25 from the character page's "IMPORT CODE FOR PATH OF BUILDING" input
- Length: 12,792 characters
- SHA-256: `B7760354DD331566E5F480BCFF9FF1029FAD7840D2504E6F5E3759F83F788CC8`
- Build: level 100 Mercenary (Gemling Legionnaire)
- Measured under PoB2 0.26.0: Life 1,808, EHP 73,157, CombinedDPS 53,698
  (the 2026-11-25 note recorded Life 1,839 / EHP 68,501 / CombinedDPS 306,512
  under PoB2 0.24.0; the 0.25.0 pre-1.0 skill table gave 310,196 DPS, while the
  1.0 client-aligned skill data in 0.25.0-injected and 0.26.0 both give 53,698)

The `pobb.in` mirror used by the live import test is
<https://pobb.in/0kwDoxV_gSel> (created from the same public code on 2026-11-25).
