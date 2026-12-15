// Etapas de um lead (campo "coluna" do card). A tela não é mais quadro: é uma lista do que fazer agora,
// separada em blocos (esperando você, esperando o lead, em negócio, encerrados).
const COLUNAS = [
  { id: 'lead',       label: 'Lead',             cor: '#7c6ff7' },
  { id: 'contato',    label: 'Contato feito',    cor: '#00b4ff' },
  { id: 'respondeu',  label: 'Respondeu',        cor: '#4fd1c5' },
  { id: 'comvoce',    label: 'É com você',       cor: '#ff6b9a' },
  { id: 'site',       label: 'Site pronto',      cor: '#a3e635' },
  { id: 'proposta',   label: 'Proposta enviada', cor: '#ff9f43' },
  { id: 'negociando', label: 'Negociando',       cor: '#ffd32a' },
  { id: 'fechado',    label: 'Fechado',          cor: '#0be881' },
  { id: 'perdido',    label: 'Perdido',          cor: '#ff5e57' },
  { id: 'depois',     label: 'Retomar depois',   cor: '#b388ff' },
];
const NEGOCIO = ['site', 'proposta', 'negociando'];
const ENCERRADO = ['fechado', 'perdido'];
const MOVER_PRA = [
  ['respondeu', 'Voltar pra conversa'], ['depois', 'Retomar depois (com data)'], ['site', 'Site pronto'], ['proposta', 'Proposta enviada'],
  ['negociando', 'Negociando'], ['fechado', 'Fechado'], ['perdido', 'Perdido'],
];

// "Retomar depois" (01/12): lead que pediu pra falar mais pra frente. Fica guardado até a data;
// no dia (ou se ele mandar mensagem antes) volta pro "Esperando você" com o lembrete.
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ddmm = (iso) => { const [, m, d] = String(iso || '').split('-'); return d ? `${d}/${m}` : ''; };
const venceu = (c) => !!c.retomarEm && c.retomarEm <= hojeISO();
const falouDepois = (c) => c.quemFalouPorUltimo === 'lead' && c.depoisDesde && c.respondeuEm && c.respondeuEm > c.depoisDesde;
const guardado = (c) => c.coluna === 'depois' && !venceu(c) && !falouDepois(c);

const GRUPOS = [
  { id: 'voce',    titulo: 'Esperando você',   dica: 'ele falou por último',                          vazio: 'Ninguém esperando você agora.' },
  { id: 'lead',    titulo: 'Esperando o lead', dica: 'você falou por último',                         vazio: 'Nenhuma conversa esperando o lead.' },
  { id: 'negocio', titulo: 'Em negócio',       dica: 'site pronto, proposta, negociando e leads cadastrados à mão', vazio: 'Nenhum lead em negócio ainda.' },
  { id: 'depois',  titulo: 'Retomar depois',   dica: 'pediram pra falar mais pra frente; no dia voltam pro "Esperando você"', vazio: 'Ninguém guardado pra depois.' },
  { id: 'fim',     titulo: 'Encerrados',       dica: 'fechados e perdidos',                           vazio: 'Nada encerrado.' },
];

const ehZap = (c) => c.origem === 'kaptar' || String(c.id).startsWith('zap-');
function grupoDo(c) {
  if (ENCERRADO.includes(c.coluna)) return 'fim';
  if (c.coluna === 'depois') return guardado(c) ? 'depois' : 'voce';
  if (ehZap(c) && c.quemFalouPorUltimo !== 'nos') return 'voce';
  if (ehZap(c) && !NEGOCIO.includes(c.coluna)) return 'lead';
  return 'negocio';
}

let cards = [];
let editingId = null;
let searchQuery = '';
const $ = (id) => document.getElementById(id);

// Fecha a janela só se o clique COMEÇOU e TERMINOU no fundo escuro. Antes, selecionar o texto da mensagem
// e soltar o mouse fora da caixa contava como clique no fundo e fechava a janela (Diego, 23/11).
function fecharNoFundo(idFundo, fechar) {
  const fundo = $(idFundo);
  let comecouNoFundo = false;
  fundo.addEventListener('mousedown', e => { comecouNoFundo = e.target === fundo; });
  fundo.addEventListener('click', e => { if (comecouNoFundo && e.target === fundo) fechar(); comecouNoFundo = false; });
}

// Linhas abertas e blocos recolhidos ficam guardados (a lista se redesenha a cada 10 s).
const cardsAbertos = new Set();
const gruposFechados = new Set((() => {
  try { const s = JSON.parse(localStorage.getItem('gruposFechados')); return Array.isArray(s) ? s : ['fim']; } catch { return ['fim']; }
})());
const salvarGrupos = () => { try { localStorage.setItem('gruposFechados', JSON.stringify([...gruposFechados])); } catch {} };

// ── API ──────────────────────────────────────────────────────
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

// ── LOAD & RENDER ────────────────────────────────────────────
// Só redesenha quando algo mudou: a lista atualiza a cada 10 s e não pode ficar piscando nem pular a rolagem.
let assinaturaQuadro = '';
// Respostas na fila (clicou em Responder com o Kaptar disparando). A posição vem da fila de verdade,
// não do aviso do card, que o vigia sobrescreve (30/11).
let filaResp = { fila: [], faltamNaLeva: 0, kaptarDisparando: false };
// Já abordados pelo sistema antigo (jul-set): telefone de 11 dígitos -> "2026-07-02". Carrega uma vez.
let jaAbordados = {};
fetch('/api/prospector/ja-abordados').then(r => r.json()).then(j => { jaAbordados = j || {}; if (cards.length) render(); }).catch(() => {});
function tagJaAbordado(c) {
  const d = telDig(c.telefone).replace(/^55(?=\d{11}$)/, '');
  const quando = jaAbordados[d];
  if (!quando) return '';
  const [a, m, dia] = quando.split('-');
  return `<span class="tag-ja" title="O sistema de prospecção antigo já tinha mandado mensagem pra esse número">já abordado em ${dia}/${m}</span>`;
}
const posNaFila = (c) => filaResp.fila.find(x => x.tel === telDig(c.telefone) || `zap-${x.tel}` === c.id);
function textoFila(item) {
  if (item && item.segurada) return 'esperando você clicar em "Disparar fila"';
  if (item && filaResp.enviando === item.tel) return 'sendo enviada agora';
  const f = filaResp.faltamNaLeva;
  return filaResp.kaptarDisparando
    ? `sai quando a leva do Kaptar terminar${f ? ` (faltam ${f} envio${f > 1 ? 's' : ''} dele)` : ''}`
    : 'saindo agora, uma por vez';
}
// Fila de respostas (01/12): "Pôr na fila" guarda; as setas mudam a ordem; "Disparar fila" manda todas,
// uma por vez, de cima pra baixo.
function renderFila() {
  const el = $('fila-resp');
  if (!el) return;
  if (!filaResp.fila.length) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  const nomeDo = (x) => {
    const c = cards.find(k => k.id === `zap-${x.tel}`) || cards.find(k => telDig(k.telefone) === x.tel);
    return c ? (c.nome || formatarTel(x.tel)) : formatarTel(x.tel);
  };
  const n = filaResp.fila.length;
  const seguradas = filaResp.fila.filter(x => x.segurada).length;
  const resumo = seguradas
    ? `${seguradas} guardada${seguradas > 1 ? 's' : ''}${seguradas < n ? `, ${n - seguradas} já saindo` : ''}. Ajuste a ordem e clique em disparar.`
    : textoFila();
  el.classList.remove('hidden');
  el.innerHTML = `<b>Fila de respostas</b><small>${esc(resumo)}</small>
    ${seguradas ? `<button type="button" class="btn-primary f-disparar" data-f="disparar">Disparar fila (${seguradas})</button>` : ''}
    <ol>${filaResp.fila.map((x, i) => {
      const agora = filaResp.enviando === x.tel;
      return `<li data-tel="${esc(x.tel)}" class="${x.segurada ? 'segurada' : 'saindo'}${agora ? ' agora' : ''}" title="${esc(x.texto || '')}">
        <span class="f-pos">${x.pos}º</span><span class="f-nome">${esc(nomeDo(x))}</span>
        ${agora ? '<em>enviando...</em>' : x.segurada ? '' : '<em>vai sair</em>'}${x.tentativas ? ` <em title="${esc(x.ultimoErro)}">tentando de novo</em>` : ''}
        <span class="f-acoes">
          <button type="button" data-f="sobe" title="Subir" ${i === 0 || agora ? 'disabled' : ''}>▲</button>
          <button type="button" data-f="desce" title="Descer" ${i === n - 1 || agora ? 'disabled' : ''}>▼</button>
          <button type="button" data-f="tirar" title="Tirar da fila (não envia)" ${agora ? 'disabled' : ''}>✕</button>
        </span>
      </li>`;
    }).join('')}</ol>`;
}
async function load() {
  const [data, fila] = await Promise.all([
    api('GET', '/api/pipeline'),
    api('GET', '/api/prospector/fila').catch(() => null),
  ]);
  const novos = data.cards || [];
  const novaFila = fila && Array.isArray(fila.fila) ? fila : { fila: [], faltamNaLeva: 0, kaptarDisparando: false, enviando: '' };
  const assinatura = JSON.stringify([novos, novaFila]);
  if (assinatura === assinaturaQuadro) return;
  assinaturaQuadro = assinatura;
  cards = novos;
  filaResp = novaFila;
  render();
  updateStats();
  renderLevas();
}

const tempo = (c) => new Date(c.respondeuEm || c.criado || 0).getTime();

function render() {
  const lista = $('lista');
  const q = searchQuery.toLowerCase();
  // Os guardados pra depois aparecem em qualquer aba de leva (senão somem quando a leva sai da tela).
  const daLeva = cardsDaLeva();
  const base = daLeva.concat(cards.filter(c => c.coluna === 'depois' && doRamo(c) && !daLeva.includes(c)));
  const visiveis = q
    ? base.filter(c => [c.nome, c.empresa, c.email, c.telefone, c.cidade].join(' ').toLowerCase().includes(q))
    : base;

  const por = {};
  GRUPOS.forEach(g => { por[g.id] = []; });
  visiveis.forEach(c => por[grupoDo(c)].push(c));
  // quem espera há mais tempo primeiro; em negócio e encerrados, o mais recente primeiro
  por.voce.sort((a, b) => tempo(a) - tempo(b));
  por.lead.sort((a, b) => tempo(a) - tempo(b));
  por.negocio.sort((a, b) => tempo(b) - tempo(a));
  por.fim.sort((a, b) => tempo(b) - tempo(a));
  por.depois.sort((a, b) => String(a.retomarEm || '9').localeCompare(String(b.retomarEm || '9')));

  const rolY = lista.scrollTop;
  lista.innerHTML = GRUPOS.map(g => {
    const itens = por[g.id];
    const fechado = gruposFechados.has(g.id);
    return `<section class="grupo g-${g.id}${fechado ? ' fechado' : ''}${itens.length ? '' : ' vazio'}" data-grupo="${g.id}">
      <button type="button" class="grupo-topo">
        <span class="grupo-seta"></span><b>${g.titulo}</b><span class="grupo-qtd">${itens.length}</span><small>${g.dica}</small>
      </button>
      <div class="grupo-corpo">${itens.length ? itens.map(renderLinha).join('') : `<p class="grupo-vazio">${g.vazio}</p>`}</div>
    </section>`;
  }).join('');
  lista.scrollTop = rolY;
  renderFila();
}

// "11959737257" -> "(11) 95973-7257"
function formatarTel(t) {
  const d = String(t || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

const TIPO_ZAP = { saudacao: 'respondeu a saudação', nao: 'disse que não', sim: 'pediu o site', audio: 'mandou áudio', duvida: 'pergunta / fora do roteiro', conversa: 'conversa',
  op_horario: 'opinião: horário', op_valor: 'opinião: valor', op_ambos: 'opinião: os dois', op_outro: 'opinião: outra coisa',
  quem: 'perguntou quem é', preco: 'perguntou o preço', jatem: 'já tem site',
  atendente: 'atendente', repassa: 'atendente vai repassar', podefalar: 'pode falar comigo' };

function quando(iso) {
  if (!iso) return '';
  const d = new Date(iso), hoje = new Date();
  const h = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === hoje.toDateString() ? `hoje ${h}` : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${h}`;
}

// "há 5 min", "há 3 h", "há 2 dias"
function desde(iso) {
  if (!iso) return '';
  const min = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'há 1 dia' : `há ${d} dias`;
}

// O que vem agora com esse lead, tirado do aviso que o prospector grava no card.
function proximoPasso(c) {
  const nf = ehZap(c) && posNaFila(c);
  if (nf) return `<span class="p-fila"><b>Na fila: ${nf.pos}º de ${filaResp.fila.length}</b> ${esc(textoFila(nf))}</span>`;
  if (c.coluna === 'depois') {
    const nota = c.notaDepois ? ` <em>${esc(c.notaDepois)}</em>` : '';
    if (falouDepois(c)) return `<span class="p-voce">mandou mensagem antes da data combinada (${ddmm(c.retomarEm)})${nota}</span>`;
    if (venceu(c)) return `<span class="p-voce"><b>Dia de retomar</b> (combinado pra ${ddmm(c.retomarEm)})${nota}</span>`;
    return `<span class="p-depois"><b>Retomar em ${ddmm(c.retomarEm) || '?'}</b>${nota}</span>`;
  }
  if (!ehZap(c)) return c.valor ? `<span class="p-valor">${esc(c.valor)}</span>` : '';
  if (c.quemFalouPorUltimo === 'nos') return '<span class="p-espera">aguardando ele responder</span>';
  const a = c.aviso || '';
  if (/^É com você/.test(a)) return `<span class="p-voce">${esc(a.replace(/^É com você:\s*/, '')) || 'saiu do roteiro'}</span>`;
  const m = /Mandaria:\s*([\s\S]*)$/.exec(a);
  if (m) {
    const rot = /Roteiro:\s*([^)]*)\)/.exec(a);
    return `<span class="p-robo"><em>${rot ? esc(rot[1]) : 'robô mandaria'}</em>${esc(m[1])}</span>`;
  }
  return a ? `<span class="p-robo">${esc(a)}</span>` : '';
}

function renderLinha(c) {
  const zap = ehZap(c);
  const aberto = cardsAbertos.has(c.id);
  const nomeCru = c.nome || '';
  const nome = /^\+?[\d\s()-]+$/.test(nomeCru) ? formatarTel(nomeCru) : (nomeCru || formatarTel(c.telefone) || 'sem nome');
  const tel = c.telefone && nomeCru.replace(/\D/g, '') !== telDig(c.telefone) ? formatarTel(c.telefone) : '';
  const lv = zap ? levaDoTel(c.telefone) : null;
  const etapa = COLUNAS.find(x => x.id === c.coluna);
  const mostraEtapa = !zap || NEGOCIO.includes(c.coluna) || ENCERRADO.includes(c.coluna) || (c.coluna === 'depois' && !guardado(c));
  const fora = c.coluna === 'comvoce' && c.quemFalouPorUltimo !== 'nos';
  const nossa = c.quemFalouPorUltimo === 'nos';

  const sub = [zap ? c.cidade : c.empresa, tel].filter(Boolean).map(esc).join(' · ');
  const fala = zap
    ? (c.previa ? `<p class="${nossa ? 'nossa' : ''}">${nossa ? '<i>você:</i> ' : ''}"${esc(c.previa)}"</p>` : '<p class="nada">sem mensagem</p>')
      + (c.tipo && !nossa ? `<span class="zap-tipo t-${esc(c.tipo)}">${esc(TIPO_ZAP[c.tipo] || c.tipo)}</span>` : '')
    : (c.notas ? `<p class="nada">${esc(c.notas)}</p>` : '');

  const links = [
    c.siteUrl ? `<a class="quick-btn" href="${esc(c.siteUrl)}" target="_blank">Ver site</a>` : '',
    c.mapsUrl ? `<a class="quick-btn" href="${esc(c.mapsUrl)}" target="_blank" title="Abrir no Google Maps">Maps</a>` : '',
    c.instagram ? `<a class="quick-btn" href="${esc(c.instagram)}" target="_blank">Insta</a>` : '',
    !zap ? '<a class="quick-btn" href="http://localhost:5002" target="_blank">Gerar proposta</a><a class="quick-btn" href="http://localhost:5003" target="_blank">Pedir avaliação</a><a class="quick-btn" href="http://localhost:5001" target="_blank">Concorrentes</a>' : '',
  ].join('');

  return `<div class="linha${aberto ? ' aberta' : ''}${fora ? ' fora' : ''}" data-id="${esc(c.id)}" data-coluna="${esc(c.coluna)}">
    <div class="l-quem">
      <b title="${esc(nomeCru)}">${esc(nome)}</b>
      <small>${sub}${zap ? `<span class="tag-ramo ${ramoDoCard(c)}" title="Roteiro de ${RAMO_NOME[ramoDoCard(c)].toLowerCase()}">${RAMO_NOME[ramoDoCard(c)]}</span>` : ''}${lv ?`<span class="tag-leva" title="${esc(nomeLeva(lv))}">Leva ${lv.numero}</span>` : ''}${zap ? tagJaAbordado(c) : ''}${mostraEtapa && etapa ? `<span class="tag-etapa" style="--cor:${etapa.cor}">${esc(etapa.label)}</span>` : ''}</small>
    </div>
    <div class="l-fala">${fala}</div>
    <div class="l-prox">${proximoPasso(c)}</div>
    <div class="l-quando" title="${esc(quando(c.respondeuEm || c.criado))}">${esc(desde(c.respondeuEm || c.criado))}</div>
    <div class="l-acoes">
      ${zap ? '<button type="button" class="btn-responder" data-acao="responder" title="Escolher uma resposta pronta e mandar pelo WhatsApp">Responder</button>' : ''}
      <select class="mover" title="Mover pra outra etapa"><option value="">Mover pra</option>${MOVER_PRA.filter(([id]) => id !== c.coluna).map(([id, r]) => `<option value="${id}">${r}</option>`).join('')}</select>
      <button type="button" class="l-btn" data-acao="editar" title="Editar">✏</button>
      <button type="button" class="l-btn del" data-acao="remover" title="Remover">✕</button>
    </div>
    <div class="l-detalhes">
      ${zap && c.empresa ? `<div class="det-linha">${esc(c.empresa)}</div>` : ''}
      ${c.email ? `<div class="det-linha">${esc(c.email)}</div>` : ''}
      ${c.aviso ? `<p class="det-nota">${esc(c.aviso)}</p>` : ''}
      ${c.notas && zap ? `<p class="det-nota">${esc(c.notas)}</p>` : ''}
      <div class="det-rodape">
        <span>${zap ? `última mensagem ${esc(quando(c.respondeuEm))}` : `criado ${esc(quando(c.criado))}`}</span>
        <div class="det-links">${links}</div>
      </div>
    </div>
  </div>`;
}

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── NÚMEROS ──────────────────────────────────────────────────
// Topo e lateral contam a mesma base: todos os leads, menos fechados e perdidos.
function updateStats() {
  const ativos = cards.filter(c => !ENCERRADO.includes(c.coluna));
  $('stat-ativos').textContent = ativos.length;
  $('stat-voce').textContent = ativos.filter(c => grupoDo(c) === 'voce').length;
  $('stat-fechados').textContent = cards.filter(c => c.coluna === 'fechado').length;
  $('total-badge').textContent = `${ativos.length} ativo${ativos.length !== 1 ? 's' : ''}`;
}

// ── MODAL ────────────────────────────────────────────────────
function openModal(id = null, coluna = 'lead') {
  editingId = id;
  const overlay = $('modal-overlay');
  $('modal-title').textContent = id ? 'Editar Lead' : 'Novo Lead';
  $('btn-salvar').textContent  = id ? 'Salvar alterações' : 'Salvar';

  if (id) {
    const c = cards.find(c => c.id === id);
    if (!c) return;
    $('f-nome').value     = c.nome || '';
    $('f-empresa').value  = c.empresa || '';
    $('f-telefone').value = c.telefone || '';
    $('f-email').value    = c.email || '';
    $('f-valor').value    = c.valor || '';
    $('f-coluna').value   = c.coluna;
    $('f-notas').value    = c.notas || '';
  } else {
    $('modal-form').reset();
    $('f-coluna').value = coluna;
  }

  overlay.classList.remove('hidden');
  setTimeout(() => $('f-nome').focus(), 50);
}

function closeModal() {
  $('modal-overlay').classList.add('hidden');
  editingId = null;
}

// ── RESPONDER (prospector) ───────────────────────────────────
// Abre a resposta padrão do roteiro já escrita; o Diego confere/edita e envia pelo WhatsApp do Kaptar.
let respTel = null, respCard = null, respOpcoes = [], respEscolhida = null;

// Qual resposta já vem marcada, pelo que o lead falou por último.
function respostaSugerida(c) {
  if (c.quemFalouPorUltimo === 'nos') return c.siteUrl ? 'cobrar' : 'assunto';
  if (c.tipo === 'sim') return c.siteUrl ? 'link' : 'separar';
  if (c.tipo === 'audio') return 'audio';
  if (c.tipo === 'nao') return 'r_nao';
  if (c.tipo === 'jatem') return 'r_jatem';
  if (c.tipo === 'preco') return 'preco';
  if (c.tipo === 'conversa') return 'gostou';
  return 'assunto'; // próximo passo do roteiro (pergunta, ponte, quem é você...)
}

function escolherResposta(id) {
  const o = respOpcoes.find(x => x.id === id) || respOpcoes[0];
  if (!o) return;
  respEscolhida = o.id;
  document.querySelectorAll('#resp-opcoes button').forEach(b => b.classList.toggle('ativo', b.dataset.id === o.id));
  const temLink = /\{link\}/.test(o.texto);
  $('resp-link-grupo').classList.toggle('hidden', !temLink);
  $('resp-antes-grupo').classList.toggle('hidden', !o.antes);
  $('resp-antes').value = o.antes || '';
  const link = $('resp-link').value.trim() || '{link}';
  $('resp-texto').value = o.texto.replace(/\{link\}/g, link);
  // 15/12: resposta com áudio do Diego (ramo festa): caixinha marcada, o áudio sai depois do texto.
  $('resp-audio-grupo').classList.toggle('hidden', !o.audio);
  $('resp-audio').checked = !!o.audio;
  $('resp-audio-nome').textContent = o.audio ? `(${o.audio})` : '';
  $('resp-texto').placeholder = o.audio && !o.texto ? 'Sem texto: vai só o áudio. Se escrever algo aqui, sai antes do áudio.' : '';
  if (respCard) respCard._linkNoTexto = link;
  $('resp-erro').textContent = '';
}

async function abrirResposta(id) {
  const c = cards.find(x => x.id === id);
  if (!c) return;
  respCard = c;
  respTel = String(c.telefone || id.replace(/^zap-/, '')).replace(/\D/g, '');
  $('resp-titulo').textContent = `Responder ${c.nome}`;
  $('resp-previa').textContent = c.previa ? `"${c.previa}"` : 'Sem mensagem.';
  $('resp-previa').parentElement.dataset.quem = c.quemFalouPorUltimo === 'nos' ? 'Você falou por último' : 'Ele falou';
  $('resp-opcoes').innerHTML = '';
  $('resp-link').value = c.siteUrl || '';
  $('resp-antes').value = ''; $('resp-texto').value = '';
  $('resp-texto').placeholder = 'Carregando as respostas...';
  $('resp-erro').textContent = '';
  $('resp-enviar').disabled = false; $('resp-enviar').textContent = 'Enviar agora';
  $('resp-fila').disabled = false; $('resp-fila').textContent = 'Pôr na fila';
  $('resp-overlay').classList.remove('hidden');
  const r = await api('GET', `/api/prospector/resposta/${respTel}`);
  if (r.error) { $('resp-erro').textContent = r.error; return; }
  respOpcoes = r.opcoes || [{ id: 'assunto', rotulo: 'Apresentação + modelo', antes: r.antes, texto: r.texto }];
  $('resp-opcoes').innerHTML = respOpcoes.map(o => `<button type="button" data-id="${esc(o.id)}">${esc(o.rotulo)}</button>`).join('');
  $('resp-opcoes').querySelectorAll('button').forEach(b => b.addEventListener('click', () => escolherResposta(b.dataset.id)));
  $('resp-texto').placeholder = '';
  escolherResposta(respostaSugerida(c));
}

// Mudou o link do site: troca no texto (se a resposta escolhida usa link).
function atualizarLink() {
  const o = respOpcoes.find(x => x.id === respEscolhida);
  if (!o || !/\{link\}/.test(o.texto)) return;
  const antigo = (respCard && respCard._linkNoTexto) || '{link}';
  const novo = $('resp-link').value.trim() || '{link}';
  $('resp-texto').value = $('resp-texto').value.split(antigo).join(novo);
  if (respCard) respCard._linkNoTexto = novo;
}

function fecharResposta() {
  if (['resp-enviar', 'resp-fila'].some(id => $(id).disabled && $(id).dataset.enviando)) return; // não fecha no meio do envio
  $('resp-overlay').classList.add('hidden');
  respTel = null;
}

async function enviarResposta(segurar = false) {
  const antesVisivel = !$('resp-antes-grupo').classList.contains('hidden');
  const mensagens = [antesVisivel ? $('resp-antes').value : '', $('resp-texto').value].map(s => s.trim()).filter(Boolean);
  const opc = respOpcoes.find(x => x.id === respEscolhida);
  if (opc && opc.audio && $('resp-audio').checked) mensagens.push(`[[audio:${opc.audio}]]`);
  if (!mensagens.length) { $('resp-erro').textContent = 'Escreva alguma coisa antes de enviar.'; return; }
  if (mensagens.some(m => m.includes('{link}'))) { $('resp-erro').textContent = 'Falta o link do site: cole no campo "Link do site".'; return; }
  // Link novo digitado aqui: fica salvo no card (aparece o "Ver site").
  const link = $('resp-link').value.trim();
  if (link && respCard && link !== respCard.siteUrl && mensagens.some(m => m.includes(link))) {
    await api('PUT', `/api/cards/${respCard.id}`, { siteUrl: link });
  }
  const btn = $(segurar ? 'resp-fila' : 'resp-enviar');
  const outro = $(segurar ? 'resp-enviar' : 'resp-fila');
  btn.disabled = true; outro.disabled = true; btn.dataset.enviando = '1';
  btn.textContent = segurar ? 'Guardando...' : (mensagens.some(m => m.startsWith('[[audio:')) ? 'Enviando mensagem e áudio...' : mensagens.length > 1 ? 'Enviando as 2 mensagens...' : 'Enviando...');
  $('resp-erro').textContent = '';
  let r;
  try { r = await api('POST', '/api/prospector/enviar', { tel: respTel, mensagens, segurar }); }
  catch (e) { r = { error: 'o CRM não respondeu: ' + e.message }; }
  delete btn.dataset.enviando;
  outro.disabled = false;
  if (r.error) {
    btn.disabled = false; btn.textContent = 'Tentar de novo';
    $('resp-erro').textContent = (segurar ? 'Não guardou: ' : 'Não enviou: ') + r.error;
    return;
  }
  fecharResposta();
  showToast(r.segurada
    ? `Guardada na fila (${r.fila}º). Clique em "Disparar fila" quando quiser mandar todas.`
    : r.fila
      ? `O Kaptar está disparando a leva: a resposta ficou na fila (${r.fila}º) e sai sozinha quando ele terminar.`
      : 'Resposta enviada no WhatsApp.');
  load();
}

// ── PLACAR DE RESPOSTA (prospector) ──────────────────────────
async function carregarPlacar() {
  const el = $('placar');
  try {
    const p = await api('GET', `/api/placar?dias=${$('placar-dias').value}`);
    if (p.error) throw new Error(p.error);
    const linha = (g) => `<tr><td>${esc(g.grupo)}</td><td>${g.responderam} de ${g.contatados}</td><td><span class="barra-taxa"><i style="width:${Math.min(100, g.taxa)}%"></i></span>${g.taxa}%</td></tr>`;
    const bloco = (titulo, gs, max = 8) => gs.length ? `<div class="placar-bloco"><h4>${titulo}</h4><table>${gs.slice(0, max).map(linha).join('')}</table></div>` : '';
    $('placar-total').textContent = `${p.geral.responderam} de ${p.geral.contatados} responderam (${p.geral.taxa}%)`;
    el.querySelector('.placar-corpo').innerHTML =
      bloco('Por dia do envio', p.porDia, 7) + bloco('Por horário', p.porFaixa) + bloco('Por dia da semana', p.porDiaDaSemana) +
      bloco('Por cidade', p.porCidade) + bloco('Por nicho', p.porNicho) + bloco('Por site (conferido)', p.porSite || []) + bloco('Por mensagem', p.porMensagem) +
      (p.diasSemVigia.length ? `<p class="placar-nota">Fora da conta (ninguém lendo o WhatsApp nesses dias): ${p.diasSemVigia.map(d => `${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)}`).join(', ')}.</p>` : '');
  } catch (e) {
    $('placar-total').textContent = 'indisponível';
    el.querySelector('.placar-corpo').innerHTML = `<p class="placar-nota">${esc(e.message)}</p>`;
  }
}

// ── TOOLS STATUS ─────────────────────────────────────────────
const toolStatus = {};

async function checkToolStatus() {
  try {
    const statuses = await api('GET', '/api/tools/status');
    statuses.forEach(s => {
      toolStatus[s.id] = s.ativo;
      const dot = $(`dot-${s.id}`);
      if (dot) dot.classList.toggle('ativo', s.ativo);

      const row = document.querySelector(`.tool-row[data-tool="${s.id}"]`);
      if (row) row.classList.toggle('offline', !s.ativo);
    });
  } catch {}
}

function showToast(msg) {
  let toast = $('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toast.classList.remove('show'), 3000);
}

// ── INIT ─────────────────────────────────────────────────────
// Link vindo de aviso do prospector: localhost:5010/#card=zap-<telefone> rola até a linha e acende ela.
function focarCardDoLink() {
  const m = /#card=([\w-]+)/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname);
  const el = document.querySelector(`.linha[data-id="${CSS.escape(m[1])}"]`);
  if (!el) { showToast('Esse lead não está mais na lista.'); return; }
  const g = el.closest('.grupo');
  if (g && g.classList.contains('fechado')) { gruposFechados.delete(g.dataset.grupo); salvarGrupos(); g.classList.remove('fechado'); }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('foco');
  setTimeout(() => el.classList.remove('foco'), 4000);
}

// ── LEVAS DE DISPARO ────────────────────────────────────────────
// Cada vez que o Kaptar dispara vira uma leva (prospector/lib/levas.mjs). Escolher uma leva filtra
// a lista só pra ela; "Todas" junta tudo. A escolha fica salva no navegador.
let levas = [];
let levaSel = (() => { try { return localStorage.getItem('levaSel') || 'todas'; } catch { return 'todas'; } })();
const telDig = (t) => String(t || '').replace(/\D/g, '');

// ── RAMO (02/12): Luta e Floricultura em abas separadas, cada uma com as levas e os leads dela.
// O ramo vem do vigia (mesmo critério que escolhe o roteiro). Card antigo sem ramo: deduz pela categoria/nome.
// 04/12: 3ª aba, Sobrancelha ('sobr').
const RAMO_FLOR = /floricultura|florista|\bflores\b|\bflor\b|loja de flor|buqu[eê]/i;
const RAMO_SOBR = /sobrancelh|micropigment|\bbrows?\b/i;
// 09/12: 4ª aba, Pousada ('pous'), mesmo critério de prospector/lib/textos.mjs (testada antes de flor).
const RAMO_POUS = /pousada|hostel|\bhot[eé]is?\b|\bhotel\b|hospedagem|hospedaria|chal[eé]s?\b|\bcamping\b|\binn\b/i;
// 14/12: 5ª aba, Festa infantil ('festa'), mesmo critério de prospector/lib/textos.mjs (testada antes de todas).
const RAMO_FESTA = /buffet|\bbuf[eê](?![a-z])|festas?\s+infant|sal[aã]o\s+de\s+(festas?|eventos?)|espa[cç]o\s+(de\s+)?(festas?|eventos?)|casa\s+de\s+festas?|festa\s+kids|kids\s+(festas?|party)|recrea[cç][aã]o\s+infantil/i;
const RAMO_NOME = { luta: 'Luta', flor: 'Floricultura', sobr: 'Sobrancelha', pous: 'Pousada', festa: 'Festa' };
const ramoDoCard = (c) => {
  if (c.ramo) return c.ramo;
  const s = `${c.empresa || ''} ${c.nome || ''}`;
  return RAMO_FESTA.test(s) ? 'festa' : RAMO_POUS.test(s) ? 'pous' : RAMO_SOBR.test(s) ? 'sobr' : RAMO_FLOR.test(s) ? 'flor' : 'luta';
};
let ramoSel = (() => { try { const r = localStorage.getItem('ramoSel'); return RAMO_NOME[r] ? r : 'luta'; } catch { return 'luta'; } })();
// Card feito à mão (sem ser do WhatsApp do Kaptar) fica na aba Luta, onde sempre esteve.
const doRamo = (c, r = ramoSel) => (ehZap(c) ? ramoDoCard(c) === r : r === 'luta');
const levasDoRamo = () => levas.filter(l => (l.ramo || 'luta') === ramoSel);

const levaAtual = () => levasDoRamo().find(l => l.id === levaSel) || null;
const levaDoTel = (tel) => { const t = telDig(tel); return levas.find(l => l.tels.includes(t)) || null; };
function nomeLeva(l) {
  return `Leva ${l.numero} · ${quando(l.inicio)}${l.cidades.length ? ' · ' + l.cidades.join(', ') : ''}`;
}
/** Leads visíveis no ramo e na leva escolhida (em "Todas", tudo do ramo; numa leva, só os leads dela). */
function cardsDaLeva() {
  const l = levaAtual();
  const base = cards.filter(c => doRamo(c));
  if (!l) return base;
  return base.filter(c => l.tels.includes(telDig(c.telefone)) && String(c.id).startsWith('zap-'));
}

async function carregarLevas() {
  try { levas = await api('GET', '/api/prospector/levas?dias=7'); } catch { levas = []; }
  if (!Array.isArray(levas)) levas = [];
  if (levaSel !== 'todas' && !levaAtual()) levaSel = 'todas';
  renderLevas();
  render();
}

function escolherRamo(r) {
  if (!RAMO_NOME[r]) return;
  ramoSel = r;
  levaSel = 'todas'; // a leva escolhida era do outro ramo
  try { localStorage.setItem('ramoSel', r); localStorage.setItem('levaSel', 'todas'); } catch {}
  renderLevas(); render();
}

function renderRamos() {
  const el = $('ramo-abas');
  if (!el) return;
  el.querySelectorAll('.ramo-aba').forEach(b => {
    const r = b.dataset.ramo;
    const esp = cards.filter(c => doRamo(c, r) && grupoDo(c) === 'voce').length;
    b.setAttribute('aria-selected', String(r === ramoSel));
    b.innerHTML = `${RAMO_NOME[r]}${esp ? `<span class="ra-esp" title="esperando você">${esp}</span>` : ''}`;
  });
}

function escolherLeva(id) {
  levaSel = id;
  try { localStorage.setItem('levaSel', id); } catch {}
  renderLevas(); render();
}

// Seletor de leva: botão + lista própria em colunas (o select nativo não deixa organizar a lista aberta).
// Só reescreve quando muda, pra não piscar com a lista aberta.
let assinaturaLevas = '';
function renderLevas() {
  renderRamos();
  const levas = levasDoRamo(); // daqui pra baixo, só as levas do ramo escolhido
  const esperandoNa = (l) => cards.filter(c => l.tels.includes(telDig(c.telefone)) && grupoDo(c) === 'voce').length;
  const total = levas.reduce((s, l) => s + l.chamados, 0);
  const totalResp = levas.reduce((s, l) => s + l.responderam, 0);
  const totalEsp = cards.filter(c => doRamo(c) && grupoDo(c) === 'voce').length;
  const pct = (r, c) => (c ? Math.round(r / c * 100) : 0);
  const quandoLeva = (l) => {
    const d = new Date(l.inicio);
    const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? `hoje ${hora}` : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hora}`;
  };
  const esperaTag = (n) => n ? `<span class="lo-esp">${n} esperando</span>` : '<span class="lo-esp vazio">nenhum</span>';
  const linha = (id, nome, quandoTxt, cidade, cham, resp, esp, viva) => `
    <button type="button" class="leva-op${levaSel === id ? ' sel' : ''}${esp ? ' tem-espera' : ''}" data-leva="${esc(id)}">
      <span class="lo-nome">${viva ? '<i class="leva-viva" title="disparando agora"></i>' : ''}${nome}</span>
      <span class="lo-quando">${quandoTxt}</span>
      <span class="lo-cidade">${esc(cidade)}</span>
      <span class="lo-num"><b>${cham}</b></span>
      <span class="lo-num"><b>${resp}</b><small>${pct(resp, cham)}%</small></span>
      ${esperaTag(esp)}
    </button>`;

  const html = `
    <div class="leva-cab"><span>Leva</span><span>Quando</span><span>Cidade</span><span class="r">Chamados</span><span class="r">Responderam</span><span class="r">Esperando você</span></div>
    ${linha('todas', 'Todas', '7 dias', `${levas.length} levas`, total, totalResp, totalEsp, false)}
    <div class="leva-div"></div>
    ${levas.map(l => linha(l.id, `Leva ${l.numero}`, quandoLeva(l), l.cidades.join(', ') || 'sem cidade', l.chamados, l.responderam, esperandoNa(l), l.emAndamento)).join('')}`;
  if (html !== assinaturaLevas) { assinaturaLevas = html; $('leva-menu').innerHTML = html; }

  // botão fechado: a leva escolhida, resumida e legível
  const l = levaAtual();
  const esp = l ? esperandoNa(l) : totalEsp;
  $('leva-btn').innerHTML = `
    <span class="lb-nome">${l ? `${l.emAndamento ? '<i class="leva-viva"></i>' : ''}Leva ${l.numero}` : 'Todas as levas'}</span>
    <span class="lb-info">${l ? `${quandoLeva(l)} · ${esc(l.cidades[0] || 'sem cidade')}` : '7 dias'}</span>
    <span class="lb-chip">${l ? l.chamados : total} chamados</span>
    <span class="lb-chip">${l ? l.responderam : totalResp} resp.</span>
    ${esp ? `<span class="lb-chip rosa">${esp} esperando</span>` : ''}
    <span class="lb-seta"></span>`;
}

function abrirMenuLeva(abrir) {
  $('leva-menu').classList.toggle('hidden', !abrir);
  $('leva-drop').classList.toggle('aberto', abrir);
}

// ── ESTADO DA OPERAÇÃO + PARAR TUDO ─────────────────────────────
let statusOp = null;
async function carregarStatus() {
  try { statusOp = await api('GET', '/api/prospector/status'); } catch { statusOp = null; }
  renderOps();
}

function renderOps() {
  const s = statusOp || {}, camp = s.campanha || {};
  const parado = !!s.parado;
  const rodando = !parado && s.kaptarAberto && camp.situacao === 'rodando';
  $('ops').classList.toggle('parado', parado);
  $('btn-parar').classList.toggle('hidden', parado);
  $('btn-retomar').classList.toggle('hidden', !parado);
  // Começar: some no PARADO; desabilita com o Kaptar fechado ou já disparando
  $('btn-comecar').classList.toggle('hidden', parado);
  $('btn-comecar').disabled = !s.kaptarAberto || camp.situacao === 'rodando';
  $('btn-comecar').title = !s.kaptarAberto ? 'Kaptar fechado: abra ele primeiro' : camp.situacao === 'rodando' ? 'O Kaptar já está disparando uma leva' : 'Dispara uma leva pela automação do Kaptar';

  const partes = parado
    ? [`<b class="e-parado">TUDO PARADO desde ${new Date(s.parado).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b>`]
    : !statusOp ? ['<span class="e-mudo">sem notícia do prospector</span>'] : [
      rodando
        ? `<span class="e-ok"><i class="leva-viva"></i>Kaptar disparando${camp.nome ? ' · ' + esc(camp.nome) : ''}</span>`
        : `<span class="e-mudo">${s.kaptarAberto ? 'Kaptar aberto, sem leva rodando' : 'Kaptar fechado'}</span>`,
      s.vigiaOk ? '<span class="e-mudo">vigia lendo o WhatsApp</span>' : '<span class="e-ruim">vigia desligado</span>',
    ];
  $('ops-estado').innerHTML = partes.join('<span class="sep"></span>');
}

// ── COMEÇAR LEVA ──
// Mesma coisa que o botão "enviar agora" da automação no Kaptar: escolhe a automação, mostra pra quem vai
// (a fila que o Kaptar mostra) e a mensagem, e só dispara no clique de confirmar.
let automacoes = [];

function saudacaoCerta() {
  const h = new Date().getHours();
  return h < 12 ? 'bom dia' : h < 18 ? 'boa tarde' : 'boa noite';
}

async function abrirComecar() {
  $('com-overlay').classList.remove('hidden');
  $('com-erro').textContent = '';
  $('com-ir').disabled = true;
  $('com-aut').innerHTML = '<option>carregando as automações do Kaptar...</option>';
  $('com-resumo').textContent = '';
  $('com-fila').innerHTML = '';
  $('com-qtd').textContent = '';
  try {
    const r = await fetch('/api/prospector/automacoes');
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    automacoes = j.filter(a => a.tipo !== 'busca');
    if (!automacoes.length) throw new Error('nenhuma automação de envio no Kaptar');
    // a ativa primeiro (é a que você usa)
    automacoes.sort((a, b) => (b.ativa - a.ativa));
    $('com-aut').innerHTML = automacoes.map(a => `<option value="${esc(a.id)}">${esc(a.nome)}${a.ativa ? '' : ' (desligada no Kaptar)'}</option>`).join('');
    await mostrarAutomacao();
  } catch (e) {
    $('com-aut').innerHTML = '';
    $('com-erro').textContent = 'Não consegui falar com o Kaptar: ' + e.message;
  }
}

async function mostrarAutomacao() {
  const a = automacoes.find(x => x.id === $('com-aut').value);
  if (!a) return;
  comFilaVazia = true;
  $('com-ir').disabled = true;
  $('com-erro').textContent = '';
  desenharMensagens(a.mensagens.length ? a.mensagens : ['']);
  $('com-resumo').innerHTML = `
    <b>Ritmo:</b> uma a cada ${a.intervaloMin} a ${a.intervaloMax} min · até ${a.porEnvio} nesta leva<br>
    <b>Leads:</b> ${a.fonteDeLeads === 'base' ? 'da base do Kaptar (o que você buscou)' : 'da fila desta automação'}`;
  $('com-fila').innerHTML = '<li class="com-vazia">carregando...</li>';
  try {
    const r = await fetch(`/api/prospector/automacoes/${encodeURIComponent(a.id)}/fila`);
    const fila = await r.json();
    if (!r.ok) throw new Error(fila.error);
    const vai = fila.slice(0, a.porEnvio);
    $('com-qtd').textContent = vai.length ? `${vai.length} academia(s)${fila.length > vai.length ? ` (${fila.length - vai.length} ficam pra próxima)` : ''}` : '';
    $('com-fila').innerHTML = vai.length
      ? vai.map(l => `<li>${esc(l.nome)}<small>${esc(l.cidade)}</small></li>`).join('')
      : '<li class="com-vazia">Ninguém na fila. Busque leads no Kaptar antes.</li>';
    comFilaVazia = !vai.length;
    conferirMensagens();
    $('com-ir').textContent = vai.length ? `Começar agora (${vai.length})` : 'Começar agora';
  } catch (e) {
    $('com-fila').innerHTML = '';
    $('com-erro').textContent = 'Não consegui ler a fila: ' + e.message;
  }
}

// Mensagens editáveis: o que está salvo no Kaptar x o que está nos campos. Com mudança não salva,
// ou com saudação errada pro horário, o "Começar agora" fica travado.
let comFilaVazia = true;
const SAUDACOES = /\b(bom dia|boa tarde|boa noite)\b/i;
const msgsNosCampos = () => [...document.querySelectorAll('#com-msgs input')].map(i => i.value.replace(/\s+/g, ' ').trim()).filter(Boolean);
const automacaoAberta = () => automacoes.find(x => x.id === $('com-aut').value);

function desenharMensagens(lista) {
  $('com-msgs').innerHTML = lista.map(m => `<div class="com-msg"><input type="text" maxlength="1000" value="${esc(m)}"><button type="button" title="Tirar esta variação">✕</button></div>`).join('');
  conferirMensagens();
}

function conferirMensagens() {
  const a = automacaoAberta();
  if (!a) return;
  const certa = saudacaoCerta();
  let temErrada = false;
  document.querySelectorAll('#com-msgs input').forEach(i => {
    const m = i.value.match(SAUDACOES);
    const errada = !!m && m[1].toLowerCase() !== certa;
    i.classList.toggle('errada', errada);
    if (errada) temErrada = true;
  });
  const atuais = msgsNosCampos();
  const mudou = JSON.stringify(atuais) !== JSON.stringify(a.mensagens);
  $('com-saudacao').textContent = `Trocar saudação pra "${certa}"`;
  $('com-saudacao').classList.toggle('hidden', !temErrada);
  $('com-salvar-msg').disabled = !mudou || !atuais.length;
  const st = $('com-msg-status');
  st.className = 'com-msg-status' + (mudou ? ' pendente' : temErrada ? ' pendente' : ' ok');
  // Saudação errada não trava mais: o CRM acerta sozinho pelo horário na hora do Começar (e o vigia, a cada 30 s).
  st.textContent = mudou ? 'mudou: salve no Kaptar antes de começar'
    : temErrada ? `a saudação vira "${certa}" sozinha ao começar` : `igual ao Kaptar · saudação automática pelo horário`;
  $('com-ir').disabled = comFilaVazia || mudou || !atuais.length;
}

function trocarSaudacao() {
  const certa = saudacaoCerta();
  document.querySelectorAll('#com-msgs input').forEach(i => {
    i.value = i.value.replace(SAUDACOES, (s) => s[0] === s[0].toUpperCase() ? certa[0].toUpperCase() + certa.slice(1) : certa);
  });
  conferirMensagens();
}

async function salvarMensagens() {
  const a = automacaoAberta();
  const mensagens = msgsNosCampos();
  $('com-salvar-msg').disabled = true; $('com-salvar-msg').textContent = 'Salvando...';
  $('com-erro').textContent = '';
  try {
    const r = await fetch(`/api/prospector/automacoes/${encodeURIComponent(a.id)}/mensagens`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mensagens }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    // confere lendo de volta do Kaptar (o que vale é o que ficou gravado lá)
    const lista = await (await fetch('/api/prospector/automacoes')).json();
    const nova = lista.find(x => x.id === a.id);
    if (nova) a.mensagens = nova.mensagens;
    desenharMensagens(a.mensagens);
  } catch (e) {
    $('com-erro').textContent = 'Não salvou no Kaptar: ' + e.message;
  }
  $('com-salvar-msg').textContent = 'Salvar no Kaptar';
  conferirMensagens();
}

async function confirmarComecar() {
  const id = $('com-aut').value;
  $('com-ir').disabled = true; $('com-ir').textContent = 'Começando...';
  $('com-erro').textContent = '';
  try {
    const r = await fetch('/api/prospector/comecar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    $('com-overlay').classList.add('hidden');
    carregarStatus();
    setTimeout(carregarLevas, 8000);
  } catch (e) {
    $('com-erro').textContent = 'O Kaptar não começou: ' + e.message;
    $('com-ir').disabled = false; $('com-ir').textContent = 'Tentar de novo';
  }
}

async function pararTudo() {
  const b = $('btn-parar');
  b.disabled = true; b.textContent = 'Parando...';
  try {
    const r = await api('POST', '/api/prospector/parar');
    if (!r.ok) throw new Error('falhou');
  } catch { alert('Não consegui parar pelo CRM. Feche o Kaptar à mão AGORA.'); }
  b.disabled = false; b.textContent = '■ PARAR TUDO';
  carregarStatus();
}

async function retomar() {
  await api('POST', '/api/prospector/retomar');
  await carregarStatus();
  alert('Prospector destravado. O Kaptar continua fechado: abra ele à mão quando quiser voltar a disparar.');
}

// ── LISTA: cliques (um listener só, a lista se redesenha sozinha) ──
function ligarLista() {
  const lista = $('lista');
  lista.addEventListener('click', async e => {
    const topo = e.target.closest('.grupo-topo');
    if (topo) {
      const g = topo.closest('.grupo');
      const id = g.dataset.grupo;
      gruposFechados.has(id) ? gruposFechados.delete(id) : gruposFechados.add(id);
      g.classList.toggle('fechado', gruposFechados.has(id));
      salvarGrupos();
      return;
    }
    const linha = e.target.closest('.linha');
    if (!linha) return;
    const id = linha.dataset.id;
    const acao = e.target.closest('[data-acao]');
    if (acao) {
      e.stopPropagation();
      if (acao.dataset.acao === 'responder') abrirResposta(id);
      else if (acao.dataset.acao === 'editar') openModal(id);
      else if (acao.dataset.acao === 'remover') {
        if (!confirm('Remover este lead do CRM?')) return;
        await api('DELETE', `/api/cards/${id}`);
        await load();
      }
      return;
    }
    // clicou em link, no "Mover pra" ou selecionando texto: não abre/fecha a linha
    if (e.target.closest('a, select, .l-detalhes') || String(window.getSelection())) return;
    const abrir = !cardsAbertos.has(id);
    abrir ? cardsAbertos.add(id) : cardsAbertos.delete(id);
    linha.classList.toggle('aberta', abrir);
  });

  lista.addEventListener('change', async e => {
    const sel = e.target.closest('select.mover');
    if (!sel || !sel.value) return;
    const id = sel.closest('.linha').dataset.id;
    const destino = COLUNAS.find(x => x.id === sel.value);
    sel.blur();
    if (sel.value === 'depois') { sel.value = ''; abrirDepois(id); return; }
    await api('PUT', `/api/cards/${id}`, { coluna: sel.value, retomarEm: '', depoisDesde: '', notaDepois: '' });
    showToast(`Movido pra "${destino ? destino.label : sel.value}".`);
    await load();
  });
}

// ── RETOMAR DEPOIS ───────────────────────────────────────────
let depoisId = null;
function abrirDepois(id) {
  depoisId = id;
  const c = cards.find(k => k.id === id) || {};
  const d = new Date(); d.setDate(d.getDate() + 7);
  const padrao = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  $('dep-nome').textContent = c.nome || formatarTel(c.telefone) || '';
  $('dep-data').min = hojeISO();
  $('dep-data').value = c.retomarEm && c.retomarEm > hojeISO() ? c.retomarEm : padrao;
  $('dep-nota').value = c.notaDepois || '';
  $('dep-erro').textContent = '';
  $('dep-overlay').classList.remove('hidden');
  setTimeout(() => $('dep-data').focus(), 50);
}
function fecharDepois() { $('dep-overlay').classList.add('hidden'); depoisId = null; }
function atalhoDepois(tipo) {
  const d = new Date();
  if (tipo === 'semana') d.setDate(d.getDate() + 7);
  else if (tipo === '15') d.setDate(d.getDate() + 15);
  else if (tipo === 'mes') { d.setMonth(d.getMonth() + 1, 1); }
  else if (tipo === 'jan') d.setFullYear(d.getFullYear() + (d.getMonth() === 0 && d.getDate() < 5 ? 0 : 1), 0, 5);
  $('dep-data').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
async function salvarDepois() {
  const data = $('dep-data').value;
  if (!data) { $('dep-erro').textContent = 'Escolha a data.'; return; }
  if (data <= hojeISO()) { $('dep-erro').textContent = 'A data tem que ser depois de hoje.'; return; }
  await api('PUT', `/api/cards/${encodeURIComponent(depoisId)}`, {
    coluna: 'depois', retomarEm: data, depoisDesde: new Date().toISOString(), notaDepois: $('dep-nota').value.trim(),
  });
  fecharDepois();
  showToast(`Guardado pra retomar em ${ddmm(data)}.`);
  await load();
}

document.addEventListener('DOMContentLoaded', () => {
  ligarLista();
  load().then(() => { focarCardDoLink(); carregarStatus(); carregarLevas(); });
  setInterval(carregarLevas, 60000);
  $('ramo-abas').addEventListener('click', e => { const b = e.target.closest('.ramo-aba'); if (b) escolherRamo(b.dataset.ramo); });
  $('leva-btn').addEventListener('click',() => abrirMenuLeva($('leva-menu').classList.contains('hidden')));
  $('leva-menu').addEventListener('click', e => {
    const op = e.target.closest('.leva-op');
    if (!op) return;
    abrirMenuLeva(false);
    escolherLeva(op.dataset.leva);
  });
  document.addEventListener('click', e => { if (!e.target.closest('#leva-drop')) abrirMenuLeva(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') abrirMenuLeva(false); });
  $('btn-parar').addEventListener('click', pararTudo);
  $('btn-comecar').addEventListener('click', abrirComecar);
  $('com-aut').addEventListener('change', mostrarAutomacao);
  $('com-ir').addEventListener('click', confirmarComecar);
  $('com-msgs').addEventListener('input', conferirMensagens);
  $('com-msgs').addEventListener('click', e => {
    if (e.target.tagName !== 'BUTTON') return;
    e.target.closest('.com-msg').remove();
    conferirMensagens();
  });
  $('com-mais').addEventListener('click', () => {
    $('com-msgs').insertAdjacentHTML('beforeend', '<div class="com-msg"><input type="text" maxlength="1000" placeholder="outra forma de dizer"><button type="button" title="Tirar esta variação">✕</button></div>');
    $('com-msgs').lastElementChild.querySelector('input').focus();
  });
  $('com-saudacao').addEventListener('click', trocarSaudacao);
  $('com-salvar-msg').addEventListener('click', salvarMensagens);
  $('com-fechar').addEventListener('click', () => $('com-overlay').classList.add('hidden'));
  $('com-cancelar').addEventListener('click', () => $('com-overlay').classList.add('hidden'));
  $('btn-retomar').addEventListener('click', retomar);
  setInterval(carregarStatus, 15000);
  window.addEventListener('hashchange', focarCardDoLink);
  $('resp-fechar').addEventListener('click', fecharResposta);
  $('resp-cancelar').addEventListener('click', fecharResposta);
  $('resp-enviar').addEventListener('click', () => enviarResposta(false));
  $('resp-fila').addEventListener('click', () => enviarResposta(true));
  // Painel da fila: subir/descer, tirar e disparar.
  $('fila-resp').addEventListener('click', async e => {
    const b = e.target.closest('button[data-f]');
    if (!b || b.disabled) return;
    const tel = b.closest('li') ? b.closest('li').dataset.tel : '';
    b.disabled = true;
    let r;
    if (b.dataset.f === 'disparar') {
      const n = filaResp.fila.filter(x => x.segurada).length;
      if (!confirm(`Mandar as ${n} resposta${n > 1 ? 's' : ''} da fila agora? Saem uma por vez, na ordem da lista.`)) { b.disabled = false; return; }
      r = await api('POST', '/api/prospector/fila/disparar');
      if (!r.error) showToast(filaResp.kaptarDisparando ? 'Fila disparada. Começa assim que a leva do Kaptar terminar.' : 'Fila disparada: saindo uma por vez.');
    } else if (b.dataset.f === 'tirar') {
      if (!confirm('Tirar essa resposta da fila? Nada é enviado.')) { b.disabled = false; return; }
      r = await api('POST', '/api/prospector/fila/tirar', { tel });
    } else {
      r = await api('POST', '/api/prospector/fila/mover', { tel, dir: b.dataset.f === 'sobe' ? -1 : 1 });
    }
    if (r && r.error) showToast(r.error);
    assinaturaQuadro = '';
    await load();
  });
  $('resp-link').addEventListener('input', atualizarLink);
  fecharNoFundo('resp-overlay', fecharResposta);
  checkToolStatus();
  setInterval(checkToolStatus, 30000);
  carregarPlacar();
  // lista a cada 10 s (o vigia lê o WhatsApp a cada 30 s); placar a cada 1 min.
  // Não redesenha com janela aberta nem com um "Mover pra"/seletor aberto (fecharia no meio do clique).
  setInterval(() => {
    if (!$('modal-overlay').classList.contains('hidden')) return;
    if (!$('dep-overlay').classList.contains('hidden') || !$('aco-overlay').classList.contains('hidden')) return;
    if (document.activeElement && document.activeElement.tagName === 'SELECT') return;
    load();
  }, 10000);
  setInterval(carregarPlacar, 60000);
  $('placar-dias').addEventListener('change', carregarPlacar);
  $('placar-toggle').addEventListener('click', () => $('placar').classList.toggle('aberto'));

  // Bloquear clique em ferramentas offline
  $('tools-nav').addEventListener('click', e => {
    const link = e.target.closest('.tool-link');
    if (!link) return;
    const row = link.closest('.tool-row');
    const tool = row && row.dataset.tool;
    if (tool && !toolStatus[tool]) {
      e.preventDefault();
      showToast(`${link.querySelector('.tool-name').textContent} está offline. Clique em ▶ para iniciar.`);
    }
  });

  // Botões de lançar ferramenta
  $('tools-nav').addEventListener('click', async e => {
    const btn = e.target.closest('.tool-launch');
    if (!btn) return;
    const tool = btn.dataset.tool;
    btn.textContent = '↻';
    btn.classList.add('loading');
    try {
      await api('POST', `/api/tools/launch/${tool}`);
      showToast('Iniciando ferramenta... aguarde alguns segundos.');
      setTimeout(checkToolStatus, 4000);
      setTimeout(checkToolStatus, 8000);
    } catch {
      showToast('Não foi possível iniciar a ferramenta.');
    } finally {
      btn.textContent = '▶';
      btn.classList.remove('loading');
    }
  });

  $('search').addEventListener('input', e => {
    searchQuery = e.target.value;
    render();
  });

  $('btn-novo').addEventListener('click', () => openModal());

  // Encerrar todos: leva pra "Perdido" (bloco Encerrados) todo lead que está na tela agora
  // (respeita a aba de leva e a busca), menos os que já estão fechados ou perdidos.
  $('btn-encerrar-todos').addEventListener('click', async () => {
    const q = searchQuery.toLowerCase();
    const alvo = cardsDaLeva()
      .filter(c => !ENCERRADO.includes(c.coluna) && c.coluna !== 'depois')
      .filter(c => !q || [c.nome, c.empresa, c.email, c.telefone, c.cidade].join(' ').toLowerCase().includes(q));
    if (!alvo.length) { showToast('Nenhum lead pra encerrar nesta tela.'); return; }
    if (!confirm(`Mandar ${alvo.length} lead${alvo.length > 1 ? 's' : ''} pra Encerrados (como Perdido)?`)) return;
    const btn = $('btn-encerrar-todos');
    btn.disabled = true;
    let feitos = 0;
    for (const c of alvo) {
      btn.textContent = `Encerrando ${++feitos}/${alvo.length}...`;
      await api('PUT', `/api/cards/${encodeURIComponent(c.id)}`, { coluna: 'perdido' });
    }
    btn.disabled = false;
    btn.textContent = 'Encerrar todos';
    showToast(`${alvo.length} lead${alvo.length > 1 ? 's' : ''} movido${alvo.length > 1 ? 's' : ''} pra Encerrados.`);
    await load();
  });

  // Acompanhar número (lead chamado à mão no WhatsApp do Kaptar)
  const fecharAco = () => $('aco-overlay').classList.add('hidden');
  $('btn-acompanhar').addEventListener('click', () => {
    ['aco-tel', 'aco-nome', 'aco-cidade'].forEach(id => { $(id).value = ''; });
    $('aco-desde').value = hojeISO(); $('aco-desde').max = hojeISO();
    $('aco-erro').textContent = '';
    $('aco-overlay').classList.remove('hidden');
    setTimeout(() => $('aco-tel').focus(), 50);
  });
  $('aco-fechar').addEventListener('click', fecharAco);
  $('aco-cancelar').addEventListener('click', fecharAco);
  fecharNoFundo('aco-overlay', fecharAco);
  $('aco-salvar').addEventListener('click', async () => {
    const r = await api('POST', '/api/prospector/acompanhar', {
      tel: $('aco-tel').value, nome: $('aco-nome').value, cidade: $('aco-cidade').value, desde: $('aco-desde').value,
    });
    if (r.error) { $('aco-erro').textContent = r.error; return; }
    fecharAco();
    showToast('Pronto: o vigia passa a acompanhar esse número. Se ele já respondeu, o card aparece em até 1 minuto.');
  });

  $('dep-fechar').addEventListener('click', fecharDepois);
  $('dep-cancelar').addEventListener('click', fecharDepois);
  $('dep-salvar').addEventListener('click', salvarDepois);
  $('dep-atalhos').addEventListener('click', e => { const b = e.target.closest('button[data-at]'); if (b) atalhoDepois(b.dataset.at); });
  fecharNoFundo('dep-overlay', fecharDepois);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharDepois(); });

  $('modal-close').addEventListener('click', closeModal);
  $('btn-cancelar').addEventListener('click', closeModal);
  fecharNoFundo('modal-overlay', closeModal);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
  });

  $('modal-form').addEventListener('submit', async e => {
    e.preventDefault();
    const body = {
      nome:     $('f-nome').value.trim(),
      empresa:  $('f-empresa').value.trim(),
      telefone: $('f-telefone').value.trim(),
      email:    $('f-email').value.trim(),
      valor:    $('f-valor').value.trim(),
      coluna:   $('f-coluna').value,
      notas:    $('f-notas').value.trim(),
    };
    if (editingId) {
      await api('PUT', `/api/cards/${editingId}`, body);
    } else {
      await api('POST', '/api/cards', body);
    }
    closeModal();
    await load();
  });
});
