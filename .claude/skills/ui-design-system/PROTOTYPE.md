# Prototype map

Index of the prototype's source code, to find a section by what it is and read only its lines. The source is the private repository `ibav-sorocaba`, frozen at commit `515a7ca`: it never changes, so these line numbers stay valid. Every range was checked against that commit.

Contents: How to read it · What it decides · Changing it · How to rewrite it · Traps · Sections, one table per page (header, home, catálogo, curso, sala de aula, Quem Somos, Nossa Fé, entrar, criar conta, perfil) · Styles.

## How to read it

The clone is an additional directory of this project on the user's machine. Without it, read from GitHub: `gh api "repos/JeanBauch/ibav-sorocaba/contents/<file>?ref=515a7ca" -H "Accept: application/vnd.github.raw"`.

1. Find the section in the tables below by its name or description.
2. Read only its lines, with `offset` and `limit`. Where items repeat, read the row that starts with "·": it is one item, and the others have the same markup.
3. Need a detail with no row? Grep that one file, then read around the match. Read a whole page only when the ticket rebuilds all of it.
4. Need all the texts of a section, such as the eight doctrines? Read its full range once and write the content file from it.

Leave out `design-reference/*.png`: the code says more, and the capture of Quem Somos is blank. Leave out `package-lock.json` and `public/` too.

Issues, specs and tickets cite a section by page and name ("protótipo, Nossa Fé › Doutrinas"), never by line. This file is the only place with line numbers.

## What it decides

The prototype is the base of the visual, the starting point of each screen: layout, proportions, order of the sections, texts, states and interactions. It does not decide architecture, accessibility or final values, and it is not a limit: see Changing it. When two sources differ, the first of this list wins:

1. The spec, with its Desvios and Mudanças visíveis, the ADRs, and Accepted changes below.
2. [SKILL.md](SKILL.md) and [TOKENS.md](TOKENS.md).
3. The screen already merged, for a section that is built.
4. The prototype's source, for a section not built yet.
5. The captures and `docs/DESIGN.md`.

## Changing it

A correction, an improvement, or an adaptation to the architecture or to what R0 already does is a valid reason to differ. The prototype alone never stops a ticket.

- **Inside the ticket's screen, easy to undo:** do it, and say in a PR comment that starts with "Mudança visual:" the section, before, after and reason. The user approves it in the visual check. Its row in Accepted changes comes later, in the retro or in a `docs/` PR: on a `feat/` or `fix/` branch this file is read-only. Until then the PR comment is the record.
- **Beyond the ticket** (another screen, a new feature, a new order of the sections): build what the spec says and open an issue with `needs-triage` for the idea. The ticket goes on.
- **The prototype would break** security, data or a behavior of R0: the existing behavior wins. Adapt the visual, as in the first case. Only a choice that is hard to reverse stops the ticket, with `NEEDS-DECISION`.

In a review, a refactor or a retro, a difference from the prototype is a finding only when it has no record. Never bring a merged screen back to the prototype on this file's account.

### Accepted changes

| Section | Change | Reason | PR |
| --- | --- | --- | --- |

## How to rewrite it

Read the markup to learn what the screen does, then build it with this project's parts. Never paste the HTML.

| In the prototype | In this project |
| --- | --- |
| One HTML file per page, with header, footer and cards repeated | One component per repeated part, with data from props; pages are Server Components |
| Inline `<script>`, `onclick`, `classList`, `innerHTML` | State in the smallest Client Component that needs it, or a primitive that already has the behavior |
| Custom classes (`bg-surface`, `py-space-2xl`) and loose hex values | The token of TOKENS.md |
| Material Symbols by name | The `lucide-react` icon with the same meaning |
| Photos from Google addresses, fonts from a CDN | Files of this project |
| Session in `localStorage`, sign-in and sign-up with `setTimeout` | The real session and actions; only the look of the busy state comes from here |
| Texts inside the markup | The versioned content file, or the database |
| `<div>` and `<span>` as title, list or button | The semantic element, held to the accessibility rules of SKILL.md |

## Traps

- **Dead code.** `index.html` lines 472-621 ("Cursos recomendados") are commented out: that section is not in the prototype.
- **The same class has different values.** 20 of the 98 theme entries differ between pages: `primary` is `#dc2626` in login and `#ffb4ab` in the other pages that define it, and `surface` has three values. Resolve a custom class in the configuration of its own page, `tailwind/<page>.config.cjs`, never in another's.
- **The header changes tone with `.scrolled`.** The rule is in `src/scripts/header.js` (observer on the hero, or 80px of scroll), and the colors in `src/styles/header.css`.
- **Each page has its own footer.** login and cadastro have none.

## Sections

Tone is night (dark background) or day. KB is the size of the whole page, to compare with reading a range.

### Header, shared by every page: `src/partials/header.html` (9 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Cabeçalho (desktop) | 4-131 | night | Brand, four links with icon, visitor and signed-in states, menu button. The SVG in 9-13 is commented out |
| Menu mobile | 134-158 | follows header | Panel below 768px: links, Entrar, Criar conta, Meu perfil, Sair |

### Home: `index.html` (52 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Hero e carrossel | 30-256 | night | Title, course carousel with arrows |
| · texto do hero | 39-47 | night | Title and subtitle only |
| · um card do carrossel | 83-115 | night | First of five alike |
| Trilhas | 258-409 | day | Heading, filter tags, five tracks in a grid of uneven spans |
| · uma trilha larga | 302-321 | day | Span 3; the narrow one (span 2) is 341-360 |
| Destaque secundário | 411-470 | night | Photo banner, course meta, two actions |
| Mais populares | 622-773 | day | Ranked cards with watermark number |
| · um card do ranking | 635-668 | day | First of four alike |
| Explore por categoria | 775-843 | day | Grid of six categories |
| · uma categoria | 781-790 | day | First of six alike |
| Rodapé | 846-871 | night | Footer of this page |
| Script do carrossel | 875-890 | none | Arrows scroll the track by 470px |

### Catálogo: `cursos.html` (55 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Título | 33-49 | day | Heading and subtitle |
| Busca | 50-71 | day | Search input with the shortcut hint |
| Seletor de formato | 72-177 | day | Vídeo, Escritos, Misto, each with a tooltip |
| Categorias, contagem e ordenação | 178-227 | day | Chips, result count, sort select |
| · um card de curso | 232-297 | day | Type "Curso". The other types: "Curso & Estudo" 298-360, "Estudo" 361-415 |
| Rodapé | 707-781 | night | Four columns |
| Script dos filtros | 784-1019 | none | Search, category and format combined; text normalized without accents |

### Página do curso: `curso.html` (45 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Hero do curso | 35-146 | night | Breadcrumb, title, meta, actions, cover |
| Sobre o curso | 153-164 | day | Long description |
| O que você vai aprender | 165-222 | day | List of outcomes |
| Currículo | 223-462 | day | Accordion with three modules |
| · um módulo | 238-317 | day | First of three alike, lessons included |
| Instrutor | 463-481 | day | Instructor card |
| Coluna lateral | 482-547 | day | Sticky: resources 484-513, share 514-529, help 530-547 |
| Modal de vídeo | 548-582 | night | Trailer dialog |
| Script | 583-645 | none | Accordion, copy link with feedback, video modal |
| Rodapé | 649-701 | night | Footer of this page |

### Sala de aula (all night): `assistir.html` (49 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Barra do curso | 28-68 | night | Back link, title, overall progress |
| Player | 74-164 | night | Poster, play button, quality badge, controls 104-164 |
| Título e ações da aula | 165-196 | night | Meta, title, Anterior, Concluir, Próxima |
| Abas | 197-219 | night | Tab bar |
| Aba: sobre a aula | 222-289 | night | Text, topics, featured material |
| Aba: materiais | 290-338 | night | List of files |
| Aba: anotações e dúvidas | 339-364 | night | Text area |
| Conteúdo do curso (lateral) | 365-622 | night | Progress and three modules |
| · um módulo | 392-464 | night | Lesson states: done 413-428, current 429-448, not started 449-464 |
| · ajuda ao aluno | 601-620 | night | Contact card |
| Script | 624-729 | none | Tabs and accordions |
| Rodapé | 732-747 | night | Compact version |

### Quem Somos: `quem-somos.html` (38 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Hero | 37-79 | night | Photo at 70% opacity under a gradient, title, text |
| Nossa história, missão e visão | 80-150 | day | Text, then the Missão and Visão cards from 117 |
| Princípios | 151-297 | night | Heading and six value cards |
| · um princípio | 169-189 | night | First of six alike |
| Localização e horários | 298-417 | day | Address card, service times, map image |
| Chamada final | 418-453 | night | Title and two actions over glows |
| Rodapé | 456-518 | night | Footer of this page |

### Nossa Fé: `nossa-fe.html` (39 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Hero | 35-79 | night | Photo under a left-to-right gradient, title, text |
| Citação bíblica | 80-94 | day | Quote with red marks |
| Doutrinas | 95-374 | day | Heading and accordion with eight items |
| · uma doutrina | 110-144 | day | First of eight alike, open; the closed state is 145-176 |
| Versículos | 375-442 | night | Three verse cards |
| · um versículo | 390-407 | night | First of three alike |
| Chamada final | 443-467 | night | Title and two actions |
| Script do acordeão | 469-503 | none | One item open at a time |
| Rodapé | 506-548 | night | Footer of this page |

### Entrar: `login.html` (18 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Painel da marca | 42-129 | night | Photo at 30% opacity under a gradient, brand, phrase, social proof 89-119 |
| Painel do formulário | 130-240 | day | Title, E-mail 145-160, Senha 161-179, remember and forgot 180-194, button 195-202, Google 210-229, link to sign up 230-236 |
| Script | 241-289 | none | Show password, busy and success states of the button (the sign-in is fake) |

### Criar conta: `cadastro.html` (17 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Painel da marca | 42-116 | night | Concentric circles, brand, phrase |
| Painel do formulário | 117-207 | day | Title, fields 131-185, divider, link to sign in 194 |
| Script | 208-262 | none | Show password, strength meter, busy state (the sign-up is fake) |

### Meu perfil (all night): `perfil.html` (37 KB)

| Section | Lines | Tone | What is there |
| --- | --- | --- | --- |
| Título da página | 43-62 | night | Heading and text |
| Coluna lateral | 65-188 | night | Avatar, stats 102-112, account menu 115-162, sign out 165-172, callout 173-188 |
| Dados pessoais | 198-283 | night | Nome, E-mail, Telefone, Faixa etária |
| Preferências de conteúdo | 286-377 | night | Interest pills: active 301-310, inactive 331-340 |
| Notificações | 380-407 | night | Toggle switch |
| Ações do formulário | 410-431 | night | Cancel and save |
| Certificado | 434-458 | night | Small card |
| Script | 461-514 | none | Pills, toggle and save feedback |
| Rodapé | 516-550 | night | Footer of this page |

## Styles

| File | What is there |
| --- | --- |
| `src/styles/header.css` | Header: container 19-77, brand 78-136, navigation 137-180, actions and session 181-244, avatar 245-319, mobile menu 320-420 |
| `src/scripts/header.js` | Session state, tone on scroll, mobile menu (Escape and wide window close it) |
| `src/styles/index.css` | Home only: overlay of the cards and glow of the hero |
| `src/styles/cursos.css` | Catálogo only: cards of equal height |
| `src/styles/<page>.css` | The others: the same base reset, nothing to copy |
| `tailwind/<page>.config.cjs` | Theme of that page only |
