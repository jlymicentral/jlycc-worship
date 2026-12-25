# Next lyric line (0.7.1)

Setting: output style `nextLine` ("Show next lyric line", Settings > Styles > Slide), default off. Turn it on for the livestream/NDI style only.
Picking: `components/output/nextLine.ts` (pure). First lyric line of the next enabled slide in layout order.
"Max lines" style: while the slide has lines left, shows the next of its own lines (that is what viewers read next).
Nothing: last slide, blank or media-only slide now or next, cleared, scripture, PDF, PowerPoint. Black and fail-safe cover it.
Draw: `output/Output.svelte`, bottom centre, 48px, 60% opacity; so manual and auto advance both update it.
Reuse: style options and layout ref. Not reused: stage next-slide item (stage layouts only).
Not built: position/size options, repeat/loop-to-start slides.
