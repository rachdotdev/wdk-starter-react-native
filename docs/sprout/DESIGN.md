# Sprout: design system and skill choices

Screen canvas (review before code): https://claude.ai/artifact/5Czj4CZMJeSMVHpZSN9ygn

## Skills evaluated

| Skill | Used? | How |
|---|---|---|
| taste-skill (leonxlnx/taste-skill 2.5) | **Partly** | Its `start.mjs brand` generated and contrast-checked the token set from our brand colours, and its type dealer picked **Manrope** (fintech, open numbers). Its interaction rules (buttons press on tap, cards lift, no carousels) carry over. Its quality gate is **not** used: it checks marketing websites (one section per screen, photographs, a headless-browser finish gate) and fails any app screen by design. |
| Design canvas first | **Yes** | All 12 screens as artboards on one canvas, with linked Play for the child and parent homes. |
| Barbie-style brand | **Yes, as inspiration** | Hot pink `#E0218A`, blush ground `#FFF5FA`, plum ink `#2A0A1E`, pill buttons, 24 px cards, a rounded bold display face (Fredoka). No Mattel marks, logo or font. |
| wdk-module-index | **Yes** | Module choice and the "what WDK doesn't do" list in `ARCHITECTURE.md`. |
| Mock data | **Yes** | One consistent demo family (Maya 11, Sofia = Parent A, Tom = Parent B, Leo 8); every number adds up across screens. In the app, mocked data is labelled. |

## Tokens

| Token | Value | Use |
|---|---|---|
| brand | `#E0218A` | primary buttons, total card, focus |
| brand-soft | `#FFE1F0` / text `#A3125F` | secondary buttons, chips |
| ground | `#FFF5FA` | screen background |
| ink / muted | `#2A0A1E` / `#7A4A64` | text |
| Allowance | `#F5A524`, tint `#FFF4D6`, text `#7A4E00` | amber |
| Save | `#2F6BFF`, tint `#E6EEFF`, text `#1D47B8` | blue |
| Spend | `#12A150`, tint `#DDF7E6`, text `#0F6B37` | green |
| Grow | `#8B5CF6`, tint `#F1EAFF`, text `#5B2BC4` | purple |
| radius | cards 24, tiles 14, buttons pill | |
| type | Fredoka 600 (display, amounts), Manrope 400–800 (text) | tabular numbers on amounts |
| motion | press scale .97 / 120 ms; reward: short confetti + count-up on Save | |
