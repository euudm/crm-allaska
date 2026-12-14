// 14/12: menu da esquerda recolhível (Diego: "essa aba na esquerda tá ocupando muito espaço").
// Tela larga: o ☰ esconde/mostra e a escolha fica salva. Tela estreita (< 1100 px): começa fechado
// e abre por cima da lista; fecha clicando fora ou com Esc.
(() => {
  const app = document.getElementById('app');
  const btn = document.getElementById('btn-menu');
  const fundo = document.getElementById('sb-fundo');
  if (!app || !btn) return;
  const estreita = () => window.matchMedia('(max-width: 1099px)').matches;
  try { if (localStorage.getItem('menuFechado') === '1') app.classList.add('sb-fechada'); } catch {}

  btn.addEventListener('click', () => {
    if (estreita()) { app.classList.toggle('sb-sobre'); return; }
    const fechada = app.classList.toggle('sb-fechada');
    try { localStorage.setItem('menuFechado', fechada ? '1' : '0'); } catch {}
  });
  const fechar = () => app.classList.remove('sb-sobre');
  fundo && fundo.addEventListener('click', fechar);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechar(); });
  window.matchMedia('(max-width: 1099px)').addEventListener('change', fechar);
})();
