// Width of a piece of text in px, for laying out legend and slider labels.
// Uses the same font as the page at the current text size, so labels still
// space out right when the phone's text size is larger (Week 7).

let canvas: HTMLCanvasElement | undefined

export function textMeasurer(
  sizeRem: number,
  weight = 500,
): (text: string, bold?: boolean) => number {
  canvas ??= document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const family = getComputedStyle(document.body).fontFamily
  const px = sizeRem * (Number.isFinite(root) ? root : 16)
  return (text, bold = false) => {
    // Labels are drawn with tabular numbers, which a canvas can't measure;
    // every digit is as wide as a 0 there, so measure them as 0s (Week 11:
    // at 320 px, three-digit wind labels ran together).
    const shape = text.replace(/[0-9]/g, '0')
    if (!ctx) return shape.length * px * 0.6
    ctx.font = `${bold ? 700 : weight} ${px}px ${family}`
    return ctx.measureText(shape).width
  }
}
