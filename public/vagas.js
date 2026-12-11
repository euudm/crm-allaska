// Página de Vagas: lista do Radar de Vagas (ALLASKA/radar-vagas) e controle das candidaturas.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ABAS = {
  novas: ['nova'],
  candidatei: ['candidatei'],
  processo: ['retorno', 'entrevista', 'proposta'],
  encerradas: ['nao_passou', 'descartada'],
};
const NOME_STATUS = {
  nova: 'Nova', candidatei: 'Candidatei', retorno: 'Recrutador respondeu', entrevista: 'Entrevista',
  proposta: 'Proposta', nao_passou: 'Não passou', descartada: 'Descartada',
};
const ESCALA = {
  '5x2': ['5x2', 'e5x2', 'Segunda a sexta, confirmado no anúncio'],
  conferir: ['5x2? conferir', 'econferir', 'Fala em segunda a sexta, mas cita sábado, domingo ou feriado: leia o anúncio'],
  nao_informada: ['escala não informada', 'esem', 'O anúncio não diz a escala'],
};
const ETQ_RUIM = /pede|sênior|carro|temporário|fora|afirmativa|PJ \(|degrau/;
const ETQ_BOA = /perto|remoto|híbrido|CLT/;

let estado = { vagas: [] };
let aba = 'novas';
const abertas = new Set();

function toast(msg) {
  const t = $('#vg-toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), 2600);
}

function dataBR(iso, comHora) {
  if (!iso) return '';
  const d = new Date(iso);
  return comHora ? d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function diasAtras(iso) {
  if (!iso) return 'data não informada';
  const d = Math.floor((Date.now() - new Date(iso)) / 86400000);
  return d <= 0 ? 'publicada hoje' : d === 1 ? 'publicada ontem' : `publicada há ${d} dias`;
}

async function carregar() {
  try {
    const r = await fetch('/api/vagas');
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.status);
    estado = j;
    desenhar();
  } catch (e) {
    $('#vg-lista').innerHTML = `<div class="vg-vazio">Não consegui ler as vagas: ${esc(e.message)}</div>`;
  }
}

function filtradas() {
  const q = $('#vg-busca').value.trim().toLowerCase();
  const so5x2 = $('#f-5x2').checked;
  const perto = $('#f-perto').checked;
  return estado.vagas.filter((v) => {
    if (!ABAS[aba].includes(v.status)) return false;
    if (so5x2 && v.escala !== '5x2') return false;
    if (perto && !(v.etiquetas || []).some((e) => /perto|remoto/.test(e))) return false;
    if (q && !`${v.titulo} ${v.empresa} ${v.cidade}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function ordenar(lista) {
  const o = $('#f-ordem').value;
  const peso = { '5x2': 0, conferir: 1, nao_informada: 2 };
  const fn = {
    padrao: (a, b) => (peso[a.escala] ?? 3) - (peso[b.escala] ?? 3) || b.nota - a.nota,
    salario: (a, b) => (b.salario?.min || 0) - (a.salario?.min || 0),
    nota: (a, b) => b.nota - a.nota,
    data: (a, b) => new Date(b.publicadaEm || 0) - new Date(a.publicadaEm || 0),
  }[o];
  // Fora da aba "novas", o que mexeu por último vem primeiro.
  if (aba !== 'novas' && o === 'padrao') return [...lista].sort((a, b) => new Date(b.statusEm || 0) - new Date(a.statusEm || 0));
  return [...lista].sort(fn);
}

function desenharInfo() {
  const info = $('#vg-info');
  const ex = estado.ultimaExecucao;
  if (estado.rodando) {
    info.textContent = `buscando vagas agora (começou ${dataBR(estado.rodando, true)})...`;
    info.classList.add('rodando');
  } else {
    info.classList.remove('rodando');
    const partes = [];
    if (estado.geradaEm) partes.push(`última busca ${dataBR(estado.geradaEm, true)}`);
    partes.push(`salário a partir de R$ ${Number(estado.salarioMinimo || 0).toLocaleString('pt-BR')}`);
    if (ex?.fontes?.indeed?.bloqueado) partes.push('Indeed pediu verificação na última busca');
    const rb = estado.robo;
    if (rb?.rodando) partes.unshift(`robô se candidatando agora${rb.fila ? ` (${rb.fila} na fila)` : ''}`);
    if (rb) partes.push(`robô hoje: ${rb.feitasHoje}/${rb.maxPorDia}`);
    info.textContent = partes.join(' · ');
  }
  $('#vg-buscar').disabled = !!estado.rodando;
  const n = paraORobo().length;
  const bt = $('#vg-robo-todas');
  bt.textContent = n ? `Candidatar em todas (${n})` : 'Candidatar em todas';
  bt.disabled = !n;
  bt.style.display = aba === 'novas' ? '' : 'none';
}

/** Vagas do InfoJobs visíveis na aba Novas que o robô ainda não tentou (ou que pararam/bateram limite). */
function paraORobo() {
  if (aba !== 'novas') return [];
  return filtradas().filter((v) => /^ij-\d+$/.test(v.id) && (!v.robo || ['limite', 'parado', 'erro'].includes(v.robo.resultado)));
}

const ORIGEM = { padrao: 'seus dados', sempre: 'resposta salva', vaga: 'respondida nesta vaga' };

/** Formulário das perguntas que o robô achou. O que ele já sabe vem preenchido; o resto você responde. */
function perguntasHTML(v) {
  const qs = v.robo?.perguntas || [];
  if (v.status !== 'nova' || v.robo?.resultado !== 'perguntas' || !qs.length) return '';
  const faltam = qs.filter((q) => q.resposta == null).length;
  const itens = qs.map((q, i) => {
    const marca = q.origem ? `<span class="vg-q-ok">${esc(ORIGEM[q.origem] || q.origem)}</span>` : '<span class="vg-q-falta">responda</span>';
    let campo;
    if (q.tipo === 'texto') {
      campo = `<textarea data-q="${i}" rows="2" maxlength="2000">${esc(q.resposta ?? '')}</textarea>`;
    } else if (q.tipo === 'opcao') {
      campo = q.opcoes.map((o) => `<label class="vg-q-op"><input type="radio" name="q-${esc(v.id)}-${i}" data-q="${i}" value="${esc(o)}" ${o === q.resposta ? 'checked' : ''}> ${esc(o)}</label>`).join('');
    } else {
      campo = '<em>formato que o robô não conhece: essa vaga precisa ser feita na mão</em>';
    }
    // Múltipla escolha costuma se repetir entre vagas ("tem experiência com X?"): "usar sempre" já vem marcado.
    // Texto livre (ex.: "por que quer trabalhar aqui?") vem desmarcado.
    const sempre = q.origem === 'padrao' ? '' : `<label class="vg-q-sempre" title="Marcado: o robô usa essa resposta sempre que a MESMA pergunta aparecer em outra vaga."><input type="checkbox" data-sempre="${i}" ${q.tipo === 'opcao' || q.origem === 'sempre' ? 'checked' : ''}> usar sempre</label>`;
    return `<div class="vg-q ${q.resposta == null ? 'falta' : ''}"><div class="vg-q-tit">${esc(q.texto)} ${marca}</div>${campo}${sempre}</div>`;
  }).join('');
  return `
    <div class="vg-perguntas">
      <h4>Perguntas da vaga · ${faltam ? `${faltam} sem resposta` : 'todas respondidas'}</h4>
      <p class="vg-q-aviso">Responda com a verdade: muitas são eliminatórias. O robô só envia quando todas tiverem resposta.</p>
      ${itens}
      <button class="principal" data-acao="responder">Salvar respostas e candidatar</button>
    </div>`;
}

function cardHTML(v) {
  const [rotEsc, clsEsc, dicaEsc] = ESCALA[v.escala] || ['', 'esem', ''];
  const notaCls = v.nota >= 80 ? 'alta' : v.nota >= 60 ? 'media' : 'baixa';
  const etqs = (v.etiquetas || []).map((e) => `<span class="vg-etq ${ETQ_RUIM.test(e) ? 'ruim' : ETQ_BOA.test(e) ? 'boa' : ''}">${esc(e)}</span>`).join('');
  const aberta = abertas.has(v.id);
  let acoes;
  // Vaga com perguntas já lidas: em vez do botão, aparece o formulário pra responder (perguntasHTML).
  const ehInfojobs = /^ij-\d+$/.test(v.id) && !(v.robo?.resultado === 'perguntas' && v.robo.perguntas?.length);
  const naFila = v.robo?.resultado === 'fila';
  const avisoRobo = v.robo ? `<span class="vg-robo ${esc(v.robo.resultado)}" title="${esc(v.robo.msg || '')}">Robô: ${esc(v.robo.texto)}${v.robo.em ? ' · ' + dataBR(v.robo.em, true) : ''}</span>` : '';
  if (v.status === 'nova') {
    acoes = `
      ${ehInfojobs ? `<button class="principal" data-acao="robo" ${naFila ? 'disabled' : ''} title="O robô abre a vaga no InfoJobs, clica em Candidatar-me e confere. Vaga com perguntas ele não responde: avisa aqui.">${naFila ? 'Na fila do robô...' : 'Candidatar pelo robô'}</button>` : ''}
      ${avisoRobo}
      <button class="${ehInfojobs ? '' : 'principal'}" data-acao="abrir" title="Copia a mensagem de apresentação e abre a vaga numa aba nova">Abrir e copiar mensagem</button>
      <button class="ok" data-acao="status" data-status="candidatei">Candidatei</button>
      <button class="fraco" data-acao="status" data-status="descartada">Descartar</button>`;
  } else {
    acoes = `
      <select data-acao="select" title="Mudar a etapa">
        ${Object.entries(NOME_STATUS).map(([k, n]) => `<option value="${k}" ${k === v.status ? 'selected' : ''}>${n}</option>`).join('')}
      </select>
      <button data-acao="abrir-so">Abrir vaga</button>
      <span class="vg-status-em">${esc(NOME_STATUS[v.status])} em ${dataBR(v.statusEm, true)}</span>
      ${avisoRobo}`;
  }
  return `
  <article class="vg-card" data-id="${esc(v.id)}">
    <div class="vg-nota ${notaCls}" title="Quanto a vaga combina com seu currículo (0 a 100)">${v.nota}</div>
    <div class="vg-corpo">
      <a class="vg-cargo" href="${esc(v.link)}" target="_blank" rel="noopener">${esc(v.titulo)}</a>
      <div class="vg-empresa">${esc(v.empresa)}</div>
      <div class="vg-linha">
        <span class="vg-salario">${esc(v.salarioTexto)}</span>
        <span class="vg-chip ${clsEsc}" title="${esc(dicaEsc)}">${esc(rotEsc)}</span>
        <span>${esc(v.cidade)}${v.modalidade ? ' · ' + esc(v.modalidade) : ''}</span>
        <span>${esc(v.fonte)} · ${diasAtras(v.publicadaEm)}</span>
      </div>
      ${etqs ? `<div class="vg-etqs">${etqs}</div>` : ''}
      <button class="vg-mais" data-acao="detalhe">${aberta ? 'fechar detalhes' : 'ver mensagem e detalhes'}</button>
    </div>
    <div class="vg-acoes">${acoes}</div>
    ${perguntasHTML(v)}
    ${aberta ? `
    <div class="vg-detalhe">
      <div>
        <h4>Do anúncio ${v.descricaoParcial ? '<span>(Indeed: só o resumo, abra a vaga)</span>' : ''}</h4>
        <pre>${esc(v.resumo || 'sem descrição')}</pre>
      </div>
      <div>
        <h4>Mensagem de apresentação <button data-acao="copiar">Copiar</button></h4>
        <textarea class="msg">${esc(v.mensagem)}</textarea>
        <h4 style="margin-top:10px">Anotação</h4>
        <textarea class="anot" placeholder="ex.: recrutadora Ana, entrevista quinta 14h">${esc(v.anotacao)}</textarea>
      </div>
    </div>` : ''}
  </article>`;
}

function desenhar() {
  desenharInfo();
  for (const [a, sts] of Object.entries(ABAS)) $('#n-' + a).textContent = estado.vagas.filter((v) => sts.includes(v.status)).length;
  const lista = ordenar(filtradas());
  const el = $('#vg-lista');
  if (!lista.length) {
    el.innerHTML = `<div class="vg-vazio">${aba === 'novas' ? 'Nenhuma vaga nova com esses filtros.' : 'Nada aqui ainda.'}</div>`;
    return;
  }
  // Na aba Novas com a ordem padrão, separa por escala (como combinado: 5x2 primeiro, sem escala no fim).
  if (aba === 'novas' && $('#f-ordem').value === 'padrao') {
    const grupos = [['5x2', 'Escala 5x2 confirmada'], ['conferir', '5x2, mas confira sábado/feriado'], ['nao_informada', 'Escala não informada no anúncio']];
    el.innerHTML = grupos.map(([k, nome]) => {
      const g = lista.filter((v) => v.escala === k);
      return g.length ? `<div class="vg-grupo">${nome} · ${g.length}</div>${g.map(cardHTML).join('')}` : '';
    }).join('');
  } else {
    el.innerHTML = lista.map(cardHTML).join('');
  }
}

async function marcar(id, corpo) {
  const r = await fetch('/api/vagas/' + encodeURIComponent(id), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  const v = estado.vagas.find((x) => x.id === id);
  if (v) Object.assign(v, { status: j.status || 'nova', statusEm: j.em || null, anotacao: j.anotacao || '' });
}

async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); return true; } catch { return false; }
}

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-acao]');
  if (!b || b.tagName === 'SELECT') return;
  const card = b.closest('.vg-card');
  const id = card?.dataset.id;
  const v = estado.vagas.find((x) => x.id === id);
  const acao = b.dataset.acao;
  try {
    if (acao === 'detalhe') { abertas.has(id) ? abertas.delete(id) : abertas.add(id); desenhar(); }
    else if (acao === 'copiar') { toast(await copiar(card.querySelector('.msg').value) ? 'Mensagem copiada' : 'Não consegui copiar: selecione e copie à mão'); }
    else if (acao === 'abrir') {
      const texto = card.querySelector('.msg')?.value || v.mensagem;
      const ok = await copiar(texto);
      window.open(v.link, '_blank', 'noopener');
      toast(ok ? 'Mensagem copiada. Quando terminar a candidatura, clique em "Candidatei".' : 'Vaga aberta (não consegui copiar a mensagem)');
    }
    else if (acao === 'abrir-so') window.open(v.link, '_blank', 'noopener');
    else if (acao === 'responder') {
      const qs = v.robo.perguntas;
      const respostas = [];
      const faltando = [];
      qs.forEach((q, i) => {
        let r = null;
        if (q.tipo === 'texto') r = card.querySelector(`textarea[data-q="${i}"]`)?.value.trim() || null;
        else if (q.tipo === 'opcao') r = card.querySelector(`input[data-q="${i}"]:checked`)?.value || null;
        if (!r) faltando.push(q.texto);
        else if (q.origem !== 'padrao') respostas.push({ pergunta: q.texto, resposta: r, sempre: !!card.querySelector(`input[data-sempre="${i}"]`)?.checked });
      });
      if (qs.some((q) => q.tipo === 'outro')) return toast('Tem pergunta num formato que o robô não conhece: essa vaga é na mão.');
      if (faltando.length) {
        card.querySelectorAll('.vg-q').forEach((el, i) => el.classList.toggle('falta', faltando.includes(qs[i].texto)));
        return toast(`Falta responder ${faltando.length} pergunta(s).`);
      }
      b.disabled = true;
      const r = await fetch(`/api/vagas/${encodeURIComponent(id)}/respostas`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ respostas }) });
      const j = await r.json();
      if (!r.ok) { b.disabled = false; throw new Error(j.error || r.status); }
      v.robo = { resultado: 'fila', texto: 'na fila do robô' };
      estado.robo = { ...(estado.robo || {}), rodando: estado.robo?.rodando || new Date().toISOString() };
      desenhar();
      mexeuPerguntasEm = 0;
      toast('Respostas salvas. O robô vai preencher e concluir a candidatura.');
    }
    else if (acao === 'robo') {
      b.disabled = true;
      const r = await fetch('/api/vagas/robo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [id] }) });
      const j = await r.json();
      if (!r.ok) { b.disabled = false; throw new Error(j.error || r.status); }
      v.robo = { resultado: 'fila', texto: 'na fila do robô' };
      estado.robo = { ...(estado.robo || {}), rodando: estado.robo?.rodando || new Date().toISOString() };
      desenhar();
      toast(j.fila ? 'Entrou na fila: o robô já está trabalhando.' : 'Robô começou: vai abrir uma janela do Chrome. Não feche.');
    }
    else if (acao === 'status') {
      await marcar(id, { status: b.dataset.status });
      abertas.delete(id);
      desenhar();
      toast(b.dataset.status === 'candidatei' ? 'Foi pra "Candidatei"' : 'Descartada: não aparece mais nas novas');
    }
  } catch (e) { toast('Erro: ' + e.message); }
});

document.addEventListener('change', async (ev) => {
  const s = ev.target.closest('select[data-acao="select"]');
  if (!s) return;
  const id = s.closest('.vg-card').dataset.id;
  try { await marcar(id, { status: s.value }); desenhar(); toast('Etapa: ' + NOME_STATUS[s.value]); }
  catch (e) { toast('Erro: ' + e.message); }
});

// Anotação salva sozinha quando sai do campo.
document.addEventListener('focusout', async (ev) => {
  if (!ev.target.classList?.contains('anot')) return;
  const id = ev.target.closest('.vg-card').dataset.id;
  const v = estado.vagas.find((x) => x.id === id);
  if (!v || v.anotacao === ev.target.value) return;
  try { await marcar(id, { anotacao: ev.target.value }); toast('Anotação salva'); } catch (e) { toast('Erro: ' + e.message); }
});

$('#vg-abas').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-aba]');
  if (!b) return;
  aba = b.dataset.aba;
  document.querySelectorAll('#vg-abas > button').forEach((x) => x.classList.toggle('ativa', x === b));
  desenhar();
});
['#vg-busca', '#f-5x2', '#f-perto', '#f-ordem'].forEach((s) => $(s).addEventListener('input', desenhar));

$('#vg-robo-todas').addEventListener('click', async () => {
  const lista = ordenar(paraORobo());
  if (!lista.length) return;
  const rb = estado.robo || {};
  const sobra = Math.max(0, (rb.maxPorDia ?? 20) - (rb.feitasHoje || 0));
  const aviso = lista.length > sobra ? `\n\nHoje ainda cabem ${sobra}. As outras ficam marcadas "limite do dia" e você clica de novo amanhã.` : '';
  if (!confirm(`Mandar ${lista.length} vaga(s) do InfoJobs pro robô, na ordem da tela?${aviso}\n\nVai abrir uma janela do Chrome: não feche. Vaga com perguntas ele não responde.`)) return;
  $('#vg-robo-todas').disabled = true;
  try {
    const ids = lista.map((v) => v.id);
    const r = await fetch('/api/vagas/robo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.status);
    lista.forEach((v) => { v.robo = { resultado: 'fila', texto: 'na fila do robô' }; });
    estado.robo = { ...rb, rodando: rb.rodando || new Date().toISOString() };
    desenhar();
    toast(`${ids.length} vaga(s) mandadas pro robô. A lista atualiza sozinha.`);
  } catch (e) { toast('Não comecei: ' + e.message); $('#vg-robo-todas').disabled = false; }
});

$('#vg-buscar').addEventListener('click', async () => {
  $('#vg-buscar').disabled = true;
  try {
    const r = await fetch('/api/vagas/buscar', { method: 'POST' });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    toast('Busca começou. Leva uns 5 a 15 minutos; a lista atualiza sozinha.');
    setTimeout(carregar, 3000);
  } catch (e) { toast('Não comecei: ' + e.message); $('#vg-buscar').disabled = false; }
});

// Enquanto a busca roda, confere a cada 20 s; parado, a cada 5 min. Não redesenha com detalhe aberto e campo em foco.
// Respondendo perguntas: não recarrega por 3 min desde o último toque, senão apaga o que foi marcado.
let mexeuPerguntasEm = 0;
['input', 'change'].forEach((t) => document.addEventListener(t, (ev) => { if (ev.target.closest?.('.vg-perguntas')) mexeuPerguntasEm = Date.now(); }));

setInterval(() => {
  if (document.activeElement?.tagName === 'TEXTAREA') return;
  if (Date.now() - mexeuPerguntasEm < 180000) return;
  if (estado.rodando || estado.robo?.rodando || Date.now() % 300000 < 20000) carregar();
}, 20000);

carregar();
