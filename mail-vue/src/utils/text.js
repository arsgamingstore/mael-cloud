export function getTextWidth(text, font = '14px sans-serif') {
    // paksa set resolusi Canvas
    const canvas = document.createElement('canvas');
    canvas.width = 2000; // canvas-nya dibikin gede
    canvas.style.width = '1000px'; // biar nggak kena efek scaling CSS
    const ctx = canvas.getContext('2d');
    ctx.font = font;
    return ctx.measureText(text).width;
}