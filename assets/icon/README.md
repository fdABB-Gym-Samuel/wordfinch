# Icon

The night finch: a yellow finch on a dark tile, with letters from several
scripts behind it (字 語 A ñ ä ж Я あ 한).

- `icon-source.svg`: the design, with the letters as text.
- `icon.svg`: the same with the letters as outlines (no fonts needed); used for 32 px and up.
- `icon-small.svg`: the finch without letters, for 16 px, where the letters only add noise.

To regenerate `icon.svg` and the PNGs in `public/icon/` (fonts: DejaVu Sans Bold and
Noto Sans CJK; pass the CJK collection's face numbers for SC and KR, see `fc-match -f "%{index}"`):

```sh
python3 scripts/icon-outline.py assets/icon/icon-source.svg assets/icon/icon.svg \
  DejaVuSans-Bold.ttf NotoSansCJK-VF.otf.ttc 2 1          # needs fonttools
rsvg-convert -w 16 -h 16 assets/icon/icon-small.svg -o public/icon/16.png
for s in 32 48 96 128; do rsvg-convert -w $s -h $s assets/icon/icon.svg -o public/icon/$s.png; done
```
