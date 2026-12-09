/**
 * Minimal regex syntax highlighting for dark code blocks (install snippets +
 * Event Dock dispatch code): comments grey, object keys blue, double-quoted
 * strings green, single-quoted strings purple, numbers orange. Everything
 * else inherits the block's base text color. Returns escaped HTML.
 */
export function highlightCode(code: string): string {
  const esc = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc
    .replace(/(\/\/[^\n]*)/g, '<span style="color:#8B949E">$1</span>')
    .replace(/("[^"]*")(\s*:)/g, '<span style="color:#79C0FF">$1</span>$2')
    .replace(/(:\s*)("[^"]*")/g, '$1<span style="color:#7EE787">$2</span>')
    .replace(/('[^']*')/g, '<span style="color:#D2A8FF">$1</span>')
    .replace(/(:\s*)(-?\d+\.?\d*)/g, '$1<span style="color:#FFA657">$2</span>');
}
