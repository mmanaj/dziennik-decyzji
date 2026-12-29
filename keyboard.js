// iPhone nie zmniejsza strony, gdy wysuwa klawiaturę, tylko przesuwa widoczny obszar.
// Górny pasek z „Zapisz” wyjeżdża wtedy poza ekran. Dopóki trwa pisanie, w każdej klatce
// dopasowujemy aplikację do obszaru nad klawiaturą.
// Żeby zmienić to zachowanie, wystarczy ten plik i jego jedno wywołanie w app.js.
export function keepAboveKeyboard(shell) {
  const vv = window.visualViewport;
  if (!vv) return;
  let running = false, stopAt = 0;
  const isTyping = () => document.activeElement?.tagName === 'TEXTAREA';

  function release() {
    shell.classList.remove('above-keyboard');
    shell.style.removeProperty('top');
    shell.style.removeProperty('height');
  }
  function showField() {
    const area = shell.querySelector('.scr'), bar = shell.querySelector('.top');
    if (!area || !isTyping()) return;
    const field = document.activeElement.getBoundingClientRect(), box = area.getBoundingClientRect();
    const top = box.top + (bar ? bar.offsetHeight : 0) + 8, bottom = box.bottom - 8;
    if (field.top < top || field.height > bottom - top) area.scrollTop += field.top - top;
    else if (field.bottom > bottom) area.scrollTop += field.bottom - bottom;
  }
  function fit() {
    const covered = document.documentElement.clientHeight - vv.height;
    const zoomed = vv.scale > 1.01;
    if (zoomed || (covered < 80 && vv.offsetTop < 1)) return release();
    if (window.scrollY) window.scrollTo(0, 0);
    shell.classList.add('above-keyboard');
    const top = `${vv.offsetTop}px`, height = `${vv.height}px`;
    if (shell.style.top !== top) shell.style.top = top;
    if (shell.style.height !== height) {
      shell.style.height = height;
      showField();
    }
  }
  function frame() {
    if (isTyping()) stopAt = performance.now() + 600; // tyle zostawiamy na schowanie klawiatury
    if (performance.now() > stopAt) {
      running = false;
      return release();
    }
    fit();
    requestAnimationFrame(frame);
  }
  shell.addEventListener('focusin', () => {
    if (running || !isTyping()) return;
    running = true;
    requestAnimationFrame(frame);
  });
}
