'use strict';

// ================== Utilidades ==================
const $ = (seletor) => document.querySelector(seletor);

const PERFIS = { admin: 'RH (Administrador)', lider: 'Líder de setor', funcionario: 'Funcionário' };
const STATUS = { agendada: 'Agendada', andamento: 'Em andamento', concluida: 'Concluída' };

const estado = { usuario: null, ferias: [], usuarios: [], setores: [] };

async function api(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const dados = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401 && url !== '/api/login') mostrarLogin();
  if (!res.ok) throw new Error(dados?.erro || `Erro ${res.status}`);
  return dados;
}

function esc(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

function formatarData(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

function hojeISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function statusFerias(f) {
  const hoje = hojeISO();
  if (f.data_fim < hoje) return 'concluida';
  if (f.data_inicio > hoje) return 'agendada';
  return 'andamento';
}

function contarDias(inicio, fim) {
  if (!inicio || !fim || fim < inicio) return null;
  return Math.round((Date.parse(fim) - Date.parse(inicio)) / 86400000) + 1;
}

function mensagem(el, texto, tipo = 'erro') {
  el.textContent = texto;
  el.className = `msg ${tipo}`;
  el.hidden = !texto;
  if (texto && tipo === 'ok') setTimeout(() => (el.hidden = true), 3000);
}

// ================== Login / sessão ==================
function mostrarLogin() {
  estado.usuario = null;
  $('#tela-app').hidden = true;
  $('#tela-login').hidden = false;
}

$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    estado.usuario = await api('/api/login', {
      method: 'POST',
      body: { login: fd.get('login'), senha: fd.get('senha') },
    });
    e.target.reset();
    mensagem($('#msg-login'), '');
    await iniciarApp();
  } catch (err) {
    mensagem($('#msg-login'), err.message);
  }
});

$('#btn-sair').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  mostrarLogin();
});

async function iniciarApp() {
  const u = estado.usuario;
  $('#tela-login').hidden = true;
  $('#tela-app').hidden = false;
  $('#info-usuario').innerHTML =
    `<strong>${esc(u.nome)}</strong> · ${esc(PERFIS[u.perfil])}${u.setor ? ' · ' + esc(u.setor) : ''}`;

  const tituloFerias = { admin: 'Férias de todos', lider: 'Férias do setor', funcionario: 'Minhas férias' }[u.perfil];
  const abas = [['ferias', tituloFerias], ['calendario', 'Calendário']];
  if (u.perfil !== 'funcionario') abas.push(['usuarios', 'Funcionários']);
  if (u.perfil === 'admin') abas.push(['setores', 'Setores']);
  abas.push(['regras', 'Regras de férias'], ['conta', 'Minha conta']);
  $('#abas').innerHTML = abas.map(([id, t]) => `<button data-aba="${id}">${esc(t)}</button>`).join('');
  $('#titulo-lista-ferias').textContent = tituloFerias;

  // Funcionário só visualiza; líder e RH lançam férias.
  $('#painel-lancar').hidden = u.perfil === 'funcionario';

  // Líder cadastra apenas funcionários do próprio setor: perfil e setor ficam fixos.
  const ehLider = u.perfil === 'lider';
  $('#campo-perfil').hidden = ehLider;
  $('#campo-setor').hidden = ehLider;
  $('#dica-form-usuario').hidden = !ehLider;
  $('#dica-form-usuario').textContent = ehLider
    ? `O funcionário será cadastrado no setor ${u.setor || ''}. Ele entra no sistema com o login e a senha definidos aqui.`
    : '';
  $('#titulo-lista-usuarios').textContent = ehLider ? `Funcionários do setor ${u.setor || ''}` : 'Funcionários e usuários';

  limparFormFerias();
  limparFormUsuario();
  $('#painel-situacao').hidden = true;
  await carregarDados();
  trocarAba('ferias');
}

$('#abas').addEventListener('click', (e) => {
  const botao = e.target.closest('button[data-aba]');
  if (botao) trocarAba(botao.dataset.aba);
});

function trocarAba(id) {
  document.querySelectorAll('.aba').forEach((s) => (s.hidden = s.id !== `aba-${id}`));
  document.querySelectorAll('#abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === id));
}

async function carregarDados() {
  const perfil = estado.usuario.perfil;
  const [ferias, usuarios = [], setores = []] = await Promise.all([
    api('/api/ferias'),
    perfil !== 'funcionario' ? api('/api/usuarios') : undefined,
    perfil === 'admin' ? api('/api/setores') : undefined,
  ]);
  Object.assign(estado, { ferias, usuarios, setores });

  renderFerias();
  renderSelectFuncionarios();
  renderFiltroSetorCalendario();
  renderCalendario();
  renderMinhaSituacao();
  atualizarInfoLancamento();
  if (perfil !== 'funcionario') {
    renderUsuarios();
    if (situacaoAbertaId) abrirSituacao(situacaoAbertaId);
  }
  if (perfil === 'admin') {
    renderSetores();
    renderSelectSetores();
  }
}

// ================== Saldo de férias (CLT) ==================
// A partir da data de admissão, calcula os períodos aquisitivos (12 meses cada),
// o prazo para tirar (12 meses seguintes) e quanto já foi lançado em cada um.
// Os dias lançados são descontados do período mais antigo primeiro.
function somarAnos(iso, anos) {
  const [a, m, d] = iso.split('-').map(Number);
  const data = new Date(Date.UTC(a + anos, m - 1, d));
  if (data.getUTCMonth() !== m - 1) data.setUTCDate(0); // 29/02 em ano não bissexto
  return data.toISOString().slice(0, 10);
}

function somarDias(iso, dias) {
  const data = new Date(iso + 'T00:00:00Z');
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

function tempoDeCasa(admissao, hoje = hojeISO()) {
  if (!admissao || admissao > hoje) return 'Ainda não começou';
  const [a1, m1, d1] = admissao.split('-').map(Number);
  const [a2, m2, d2] = hoje.split('-').map(Number);
  let meses = (a2 - a1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  const anos = Math.floor(meses / 12);
  meses %= 12;
  const partes = [];
  if (anos) partes.push(`${anos} ano${anos > 1 ? 's' : ''}`);
  if (meses) partes.push(`${meses} ${meses > 1 ? 'meses' : 'mês'}`);
  return partes.join(' e ') || 'Menos de 1 mês';
}

function situacaoFerias(usuario, hoje = hojeISO()) {
  const admissao = usuario?.data_admissao;
  if (!admissao) return null;

  const periodos = [];
  for (let k = 0; k < 80; k++) {
    const inicio = somarAnos(admissao, k);
    if (inicio > hoje) break;
    const fim = somarDias(somarAnos(admissao, k + 1), -1);
    periodos.push({
      numero: k + 1,
      inicio,
      fim,
      completo: fim < hoje,
      direitoEm: somarAnos(admissao, k + 1),
      limite: somarDias(somarAnos(admissao, k + 2), -1),
      usados: 0,
    });
  }

  let diasLancados = estado.ferias
    .filter((f) => f.usuario_id === usuario.id)
    .reduce((soma, f) => soma + f.dias, 0);

  for (const p of periodos) {
    if (!p.completo) continue;
    p.usados = Math.min(30, diasLancados);
    diasLancados -= p.usados;
  }
  const emAquisicao = periodos.find((p) => !p.completo);
  if (emAquisicao) emAquisicao.usados = diasLancados; // férias antecipadas/coletivas
  else if (diasLancados > 0 && periodos.length) periodos[periodos.length - 1].usados += diasLancados;

  for (const p of periodos) {
    p.saldo = p.completo ? Math.max(0, 30 - p.usados) : 0;
    if (!p.completo) p.status = 'aquisicao';
    else if (p.saldo === 0) p.status = 'quitado';
    else if (p.limite < hoje) p.status = 'vencido';
    else p.status = 'a-vencer';
  }

  const pendentes = periodos.filter((p) => p.saldo > 0);
  return {
    admissao,
    tempo: tempoDeCasa(admissao, hoje),
    periodos,
    saldo: pendentes.reduce((s, p) => s + p.saldo, 0),
    vencidos: pendentes.filter((p) => p.status === 'vencido').length,
    proximoLimite: pendentes.find((p) => p.status === 'a-vencer')?.limite || null,
    proximoDireito: emAquisicao?.direitoEm || null,
  };
}

const STATUS_PERIODO = {
  quitado: 'Quitado',
  'a-vencer': 'Dentro do prazo',
  vencido: 'Vencido (pagar em dobro)',
  aquisicao: 'Em aquisição',
};

function htmlSituacao(sit) {
  if (!sit) return '<p class="sutil">Data de admissão não cadastrada. Peça ao RH ou ao seu líder para preencher.</p>';
  const resumo = `
    <div class="resumo-situacao">
      <div><span>Admissão</span><strong>${formatarData(sit.admissao)}</strong></div>
      <div><span>Tempo de casa</span><strong>${esc(sit.tempo)}</strong></div>
      <div class="${sit.vencidos ? 'alerta' : ''}"><span>Saldo disponível</span><strong>${sit.saldo} dia(s)</strong></div>
      <div class="${sit.vencidos ? 'alerta' : ''}"><span>Tirar até</span><strong>${
        sit.vencidos ? 'Prazo vencido!' : sit.proximoLimite ? formatarData(sit.proximoLimite) : '—'
      }</strong></div>
      <div><span>Próximo direito (+30 dias)</span><strong>${sit.proximoDireito ? formatarData(sit.proximoDireito) : '—'}</strong></div>
    </div>`;
  const linhas = [...sit.periodos].reverse().map((p) => `<tr>
      <td>${p.numero}º</td>
      <td>${formatarData(p.inicio)} a ${formatarData(p.fim)}</td>
      <td>${p.completo ? formatarData(p.limite) : `direito em ${formatarData(p.direitoEm)}`}</td>
      <td>${p.completo ? 30 : '—'}</td>
      <td>${p.usados}</td>
      <td>${p.completo ? p.saldo : '—'}</td>
      <td><span class="etiqueta ${p.status}">${STATUS_PERIODO[p.status]}</span></td>
    </tr>`).join('');
  return resumo + `
    <div class="tabela-rolagem"><table>
      <thead><tr><th>Período</th><th>Aquisitivo</th><th>Tirar até</th><th>Direito</th><th>Lançados</th><th>Saldo</th><th>Situação</th></tr></thead>
      <tbody>${linhas || '<tr><td colspan="7" class="vazio">Sem períodos ainda.</td></tr>'}</tbody>
    </table></div>`;
}

function renderMinhaSituacao() {
  const u = estado.usuario;
  const mostrar = u.perfil !== 'admin' || !!u.data_admissao;
  $('#painel-minha-situacao').hidden = !mostrar;
  if (mostrar) $('#minha-situacao').innerHTML = htmlSituacao(situacaoFerias(u));
}

// Alertas (não bloqueiam) ao lançar férias, com base nas regras da CLT.
function atualizarInfoLancamento() {
  const form = $('#form-ferias');
  const alvo = estado.usuarios.find((x) => x.id === Number(form.usuario_id.value));
  const info = $('#info-funcionario');
  const avisos = [];

  if (!alvo) {
    info.hidden = true;
  } else {
    const sit = situacaoFerias(alvo);
    info.hidden = false;
    info.innerHTML = sit
      ? `<strong>${esc(alvo.nome)}</strong> · Admissão ${formatarData(sit.admissao)} (${esc(sit.tempo)}) · ` +
        `Saldo: <strong>${sit.saldo} dia(s)</strong>` +
        (sit.vencidos ? ' · <strong style="color:var(--cor-perigo)">tem férias vencidas</strong>'
          : sit.proximoLimite ? ` · Tirar até ${formatarData(sit.proximoLimite)}` : '')
      : `<strong>${esc(alvo.nome)}</strong> · sem data de admissão cadastrada`;

    const inicio = form.data_inicio.value;
    const fim = form.data_fim.value;
    if (inicio) {
      const diaSemana = new Date(inicio + 'T00:00:00Z').getUTCDay();
      if (diaSemana === 5 || diaSemana === 6) {
        avisos.push('A CLT não permite iniciar férias nos 2 dias antes do descanso semanal (sexta ou sábado).');
      }
      const antecedencia = Math.round((Date.parse(inicio) - Date.parse(hojeISO())) / 86400000);
      if (antecedencia < 30) avisos.push(`O aviso de férias deve ser dado com 30 dias de antecedência (faltam ${antecedencia} dia(s)).`);
      if (sit && somarAnos(sit.admissao, 1) > inicio) {
        avisos.push('O funcionário ainda não terá 12 meses de casa nessa data (só em férias coletivas ou antecipadas).');
      }
    }
    const dias = contarDias(inicio, fim);
    if (sit && dias) {
      // Na edição, os dias do próprio lançamento já estão descontados do saldo.
      const editando = estado.ferias.find((f) => f.id === Number(form.editando_id.value));
      const saldoReal = sit.saldo + (editando && editando.usuario_id === alvo.id ? editando.dias : 0);
      if (dias > saldoReal) avisos.push(`O período (${dias} dias) é maior que o saldo disponível (${saldoReal} dias).`);
    }
  }
  $('#avisos-ferias').innerHTML = avisos.map((a) => `<li>${esc(a)}</li>`).join('');
  $('#avisos-ferias').hidden = avisos.length === 0;
}

// ================== Férias ==================
function podeGerenciarFeriasDe(usuarioId) {
  const u = estado.usuario;
  if (u.perfil === 'admin') return true;
  if (u.perfil === 'lider') {
    const alvo = estado.usuarios.find((x) => x.id === usuarioId);
    return !!alvo && alvo.perfil === 'funcionario';
  }
  return false;
}

function renderSelectFuncionarios() {
  const opcoes = estado.usuarios
    .filter((x) => x.ativo && podeGerenciarFeriasDe(x.id))
    .map((x) => `<option value="${x.id}">${esc(x.nome)}${x.setor ? ' — ' + esc(x.setor) : ''}</option>`);
  $('#form-ferias [name=usuario_id]').innerHTML =
    '<option value="">Selecione...</option>' + opcoes.join('');
}

function renderFerias() {
  const busca = $('#filtro-busca').value.trim().toLowerCase();
  const filtroStatus = $('#filtro-status').value;
  const lista = estado.ferias.filter(
    (f) =>
      (!busca || f.funcionario.toLowerCase().includes(busca)) &&
      (!filtroStatus || statusFerias(f) === filtroStatus)
  );

  const totalDias = lista.reduce((soma, f) => soma + f.dias, 0);
  $('#resumo-ferias').textContent =
    `${lista.length} período(s) · ${totalDias} dia(s) no total`;

  if (lista.length === 0) {
    $('#tabela-ferias').innerHTML = '<tr><td colspan="9" class="vazio">Nenhuma férias encontrada.</td></tr>';
    return;
  }

  $('#tabela-ferias').innerHTML = lista
    .map((f) => {
      const status = statusFerias(f);
      const acoes = podeGerenciarFeriasDe(f.usuario_id)
        ? `<button class="link" data-acao="editar-ferias" data-id="${f.id}">Editar</button>
           <button class="link perigo" data-acao="excluir-ferias" data-id="${f.id}">Excluir</button>`
        : '';
      return `<tr>
        <td>${esc(f.funcionario)}</td>
        <td>${esc(f.setor)}</td>
        <td>${formatarData(f.data_inicio)}</td>
        <td>${formatarData(f.data_fim)}</td>
        <td>${f.dias}</td>
        <td><span class="etiqueta ${status}">${STATUS[status]}</span></td>
        <td class="obs">${esc(f.observacao)}</td>
        <td>${esc(f.lancado_por)}</td>
        <td class="acoes">${acoes}</td>
      </tr>`;
    })
    .join('');
}

$('#filtro-busca').addEventListener('input', renderFerias);
$('#filtro-status').addEventListener('change', renderFerias);

const formFerias = $('#form-ferias');

function atualizarDiasCalculados() {
  const dias = contarDias(formFerias.data_inicio.value, formFerias.data_fim.value);
  $('#dias-calculados').textContent = dias ? `${dias} dia(s)` : '–';
  atualizarInfoLancamento();
}
formFerias.data_inicio.addEventListener('change', atualizarDiasCalculados);
formFerias.data_fim.addEventListener('change', atualizarDiasCalculados);
formFerias.usuario_id.addEventListener('change', atualizarInfoLancamento);

function limparFormFerias() {
  formFerias.reset();
  formFerias.editando_id.value = '';
  $('#titulo-form-ferias').textContent = 'Lançar férias';
  $('#btn-cancelar-ferias').hidden = true;
  atualizarDiasCalculados();
}

$('#btn-cancelar-ferias').addEventListener('click', limparFormFerias);

formFerias.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = formFerias.editando_id.value;
  const body = {
    usuario_id: Number(formFerias.usuario_id.value),
    data_inicio: formFerias.data_inicio.value,
    data_fim: formFerias.data_fim.value,
    observacao: formFerias.observacao.value,
  };
  try {
    await api(id ? `/api/ferias/${id}` : '/api/ferias', { method: id ? 'PUT' : 'POST', body });
    mensagem($('#msg-ferias'), id ? 'Férias atualizadas.' : 'Férias lançadas com sucesso.', 'ok');
    limparFormFerias();
    await carregarDados();
  } catch (err) {
    mensagem($('#msg-ferias'), err.message);
  }
});

$('#tabela-ferias').addEventListener('click', async (e) => {
  const botao = e.target.closest('button[data-acao]');
  if (!botao) return;
  const f = estado.ferias.find((x) => x.id === Number(botao.dataset.id));
  if (!f) return;

  if (botao.dataset.acao === 'editar-ferias') {
    formFerias.editando_id.value = f.id;
    formFerias.usuario_id.value = f.usuario_id;
    formFerias.data_inicio.value = f.data_inicio;
    formFerias.data_fim.value = f.data_fim;
    formFerias.observacao.value = f.observacao ?? '';
    $('#titulo-form-ferias').textContent = `Editando férias de ${f.funcionario}`;
    $('#btn-cancelar-ferias').hidden = false;
    atualizarDiasCalculados();
    $('#painel-lancar').scrollIntoView({ behavior: 'smooth' });
  }

  if (botao.dataset.acao === 'excluir-ferias') {
    const texto = `Excluir as férias de ${f.funcionario} (${formatarData(f.data_inicio)} a ${formatarData(f.data_fim)})?`;
    if (!confirm(texto)) return;
    try {
      await api(`/api/ferias/${f.id}`, { method: 'DELETE' });
      await carregarDados();
    } catch (err) {
      alert(err.message);
    }
  }
});

// ================== Calendário ==================
const ANO_MIN = 2020;
const ANO_MAX = 2050;
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const cal = { ano: new Date().getFullYear(), mes: new Date().getMonth(), diaSelecionado: null };

const pad2 = (n) => String(n).padStart(2, '0');
const isoDe = (ano, mes, dia) => `${ano}-${pad2(mes + 1)}-${pad2(dia)}`;

// Cor fixa por pessoa (a mesma em todo o calendário).
function corPessoa(usuarioId) {
  const matiz = Math.round((usuarioId * 137.508) % 360);
  return `background:hsl(${matiz} 75% 90%);color:hsl(${matiz} 60% 28%)`;
}

// Monta os selects de mês e ano (2020 a 2050) uma única vez.
$('#cal-mes').innerHTML = MESES.map((m, i) => `<option value="${i}">${m}</option>`).join('');
$('#cal-ano').innerHTML = Array.from({ length: ANO_MAX - ANO_MIN + 1 }, (_, i) => ANO_MIN + i)
  .map((a) => `<option value="${a}">${a}</option>`).join('');

function renderFiltroSetorCalendario() {
  const sel = $('#cal-setor');
  // Só o RH vê vários setores; para ele, o filtro ajuda a não lotar o calendário.
  sel.hidden = estado.usuario.perfil !== 'admin';
  if (sel.hidden) return;
  const atual = sel.value;
  sel.innerHTML = '<option value="">Todos os setores</option>' +
    estado.setores.map((s) => `<option value="${s.id}">${esc(s.nome)}</option>`).join('');
  sel.value = atual;
}

function feriasDoCalendario() {
  const setor = $('#cal-setor').value;
  return setor ? estado.ferias.filter((f) => String(f.setor_id) === setor) : estado.ferias;
}

function irParaMes(ano, mes) {
  if (mes < 0) { mes = 11; ano--; }
  if (mes > 11) { mes = 0; ano++; }
  if (ano < ANO_MIN || ano > ANO_MAX) return;
  Object.assign(cal, { ano, mes, diaSelecionado: null });
  renderCalendario();
}

function renderCalendario() {
  $('#cal-mes').value = cal.mes;
  $('#cal-ano').value = cal.ano;
  $('#cal-anterior').disabled = cal.ano === ANO_MIN && cal.mes === 0;
  $('#cal-proximo').disabled = cal.ano === ANO_MAX && cal.mes === 11;

  const diasNoMes = new Date(cal.ano, cal.mes + 1, 0).getDate();
  const primeiroDiaSemana = new Date(cal.ano, cal.mes, 1).getDay();
  const inicioMes = isoDe(cal.ano, cal.mes, 1);
  const fimMes = isoDe(cal.ano, cal.mes, diasNoMes);
  const hoje = hojeISO();

  // Férias que encostam neste mês, ordenadas por data de início.
  const doMes = feriasDoCalendario()
    .filter((f) => f.data_inicio <= fimMes && f.data_fim >= inicioMes)
    .sort((a, b) => a.data_inicio.localeCompare(b.data_inicio) || a.funcionario.localeCompare(b.funcionario));

  const celulas = [];
  for (let i = 0; i < primeiroDiaSemana; i++) celulas.push('<div class="dia vazio-cal"></div>');

  const MAX_NOMES = 3;
  for (let d = 1; d <= diasNoMes; d++) {
    const iso = isoDe(cal.ano, cal.mes, d);
    const pessoas = doMes.filter((f) => f.data_inicio <= iso && f.data_fim >= iso);
    const diaSemana = (primeiroDiaSemana + d - 1) % 7;
    const classes = ['dia'];
    if (iso === hoje) classes.push('hoje');
    if (diaSemana === 0 || diaSemana === 6) classes.push('fds');
    if (iso === cal.diaSelecionado) classes.push('selecionado');

    const nomes = pessoas.slice(0, MAX_NOMES)
      .map((f) => `<span class="pessoa" style="${corPessoa(f.usuario_id)}">${esc(f.funcionario)}</span>`)
      .join('');
    const mais = pessoas.length > MAX_NOMES ? `<span class="mais">+${pessoas.length - MAX_NOMES} pessoa(s)</span>` : '';
    const dica = pessoas.length ? pessoas.map((f) => f.funcionario).join(', ') : 'Ninguém de férias';

    celulas.push(
      `<div class="${classes.join(' ')}" data-data="${iso}" title="${esc(dica)}">
        <span class="num">${d}</span>${nomes}${mais}
      </div>`
    );
  }
  $('#cal-dias').innerHTML = celulas.join('');

  const qtdPessoas = new Set(doMes.map((f) => f.usuario_id)).size;
  $('#cal-resumo').textContent = qtdPessoas
    ? `${qtdPessoas} pessoa(s) de férias em ${MESES[cal.mes]} de ${cal.ano}. Clique em um dia para ver os detalhes.`
    : `Ninguém de férias em ${MESES[cal.mes]} de ${cal.ano}.`;

  renderDetalheCalendario(doMes);
}

function renderDetalheCalendario(doMes) {
  const dia = cal.diaSelecionado;
  const lista = dia ? doMes.filter((f) => f.data_inicio <= dia && f.data_fim >= dia) : doMes;
  $('#cal-detalhe-titulo').textContent = dia
    ? `De férias em ${formatarData(dia)}`
    : `De férias em ${MESES[cal.mes]} de ${cal.ano}`;

  $('#cal-detalhe').innerHTML = lista.length
    ? lista.map((f) => `<li>
        <span class="pessoa" style="${corPessoa(f.usuario_id)}">${esc(f.funcionario)}</span>
        <span class="sutil">${esc(f.setor || '')} · ${formatarData(f.data_inicio)} a ${formatarData(f.data_fim)} (${f.dias} dias)</span>
      </li>`).join('')
    : '<li class="vazio sutil">Ninguém de férias.</li>';
}

$('#cal-anterior').addEventListener('click', () => irParaMes(cal.ano, cal.mes - 1));
$('#cal-proximo').addEventListener('click', () => irParaMes(cal.ano, cal.mes + 1));
$('#cal-mes').addEventListener('change', (e) => irParaMes(cal.ano, Number(e.target.value)));
$('#cal-ano').addEventListener('change', (e) => irParaMes(Number(e.target.value), cal.mes));
$('#cal-hoje').addEventListener('click', () => {
  const h = new Date();
  irParaMes(h.getFullYear(), h.getMonth());
});
$('#cal-setor').addEventListener('change', () => { cal.diaSelecionado = null; renderCalendario(); });
$('#cal-dias').addEventListener('click', (e) => {
  const celula = e.target.closest('.dia[data-data]');
  if (!celula) return;
  // Clicar de novo no mesmo dia volta a mostrar o mês inteiro.
  cal.diaSelecionado = cal.diaSelecionado === celula.dataset.data ? null : celula.dataset.data;
  renderCalendario();
});

// ================== Funcionários (RH e líder) ==================
const formUsuario = $('#form-usuario');

function renderSelectSetores() {
  formUsuario.setor_id.innerHTML =
    '<option value="">— Sem setor —</option>' +
    estado.setores.map((s) => `<option value="${s.id}">${esc(s.nome)}</option>`).join('');
}

let situacaoAbertaId = null;

// O líder só edita funcionários do próprio setor (não edita a si mesmo nem outros líderes).
function podeEditarUsuario(u) {
  if (estado.usuario.perfil === 'admin') return true;
  return estado.usuario.perfil === 'lider' && u.perfil === 'funcionario';
}

function renderUsuarios() {
  const ehAdmin = estado.usuario.perfil === 'admin';
  $('#tabela-usuarios').innerHTML = estado.usuarios
    .map((u) => {
      const sit = situacaoFerias(u);
      const tirarAte = !sit ? '—'
        : sit.vencidos ? '<span class="etiqueta vencido">Vencido</span>'
        : sit.proximoLimite ? formatarData(sit.proximoLimite) : '—';
      const editar = podeEditarUsuario(u)
        ? `<button class="link" data-acao="editar-usuario" data-id="${u.id}">Editar</button>` : '';
      const excluir = ehAdmin && u.id !== estado.usuario.id
        ? `<button class="link perigo" data-acao="excluir-usuario" data-id="${u.id}">Excluir</button>` : '';
      return `<tr>
        <td>${esc(u.nome)}</td>
        <td>${esc(u.login)}</td>
        <td>${esc(PERFIS[u.perfil])}</td>
        <td>${esc(u.setor) || '—'}</td>
        <td>${u.data_admissao ? formatarData(u.data_admissao) : '—'}</td>
        <td>${sit ? esc(sit.tempo) : '—'}</td>
        <td>${sit ? `${sit.saldo} dia(s)` : '—'}</td>
        <td>${tirarAte}</td>
        <td><span class="etiqueta ${u.ativo ? 'ativo' : 'inativo'}">${u.ativo ? 'Ativo' : 'Inativo'}</span></td>
        <td class="acoes">
          <button class="link" data-acao="situacao-usuario" data-id="${u.id}">Férias</button>
          ${editar}${excluir}
        </td>
      </tr>`;
    })
    .join('');
}

function abrirSituacao(id) {
  const u = estado.usuarios.find((x) => x.id === id);
  if (!u) {
    situacaoAbertaId = null;
    $('#painel-situacao').hidden = true;
    return;
  }
  situacaoAbertaId = id;
  $('#titulo-situacao').textContent = `Situação de férias — ${u.nome}`;
  $('#situacao-detalhe').innerHTML = htmlSituacao(situacaoFerias(u));
  $('#painel-situacao').hidden = false;
}

$('#btn-fechar-situacao').addEventListener('click', () => {
  situacaoAbertaId = null;
  $('#painel-situacao').hidden = true;
});

function limparFormUsuario() {
  formUsuario.reset();
  formUsuario.editando_id.value = '';
  formUsuario.senha.placeholder = '';
  formUsuario.senha.required = true;
  $('#titulo-form-usuario').textContent = 'Novo funcionário';
  $('#btn-cancelar-usuario').hidden = true;
}

$('#btn-cancelar-usuario').addEventListener('click', limparFormUsuario);

formUsuario.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = formUsuario.editando_id.value;
  const body = {
    nome: formUsuario.nome.value,
    login: formUsuario.login.value,
    senha: formUsuario.senha.value,
    perfil: formUsuario.perfil.value,
    setor_id: formUsuario.setor_id.value ? Number(formUsuario.setor_id.value) : null,
    ativo: formUsuario.ativo.checked,
    data_admissao: formUsuario.data_admissao.value,
  };
  try {
    await api(id ? `/api/usuarios/${id}` : '/api/usuarios', { method: id ? 'PUT' : 'POST', body });
    mensagem($('#msg-usuario'), id ? 'Funcionário atualizado.' : 'Funcionário cadastrado.', 'ok');
    limparFormUsuario();
    await carregarDados();
  } catch (err) {
    mensagem($('#msg-usuario'), err.message);
  }
});

$('#tabela-usuarios').addEventListener('click', async (e) => {
  const botao = e.target.closest('button[data-acao]');
  if (!botao) return;
  const u = estado.usuarios.find((x) => x.id === Number(botao.dataset.id));
  if (!u) return;

  if (botao.dataset.acao === 'situacao-usuario') {
    abrirSituacao(u.id);
    $('#painel-situacao').scrollIntoView({ behavior: 'smooth' });
  }

  if (botao.dataset.acao === 'editar-usuario') {
    formUsuario.editando_id.value = u.id;
    formUsuario.data_admissao.value = u.data_admissao ?? '';
    formUsuario.nome.value = u.nome;
    formUsuario.login.value = u.login;
    formUsuario.senha.value = '';
    formUsuario.senha.required = false;
    formUsuario.senha.placeholder = 'Deixe em branco para manter';
    formUsuario.perfil.value = u.perfil;
    formUsuario.setor_id.value = u.setor_id ?? '';
    formUsuario.ativo.checked = !!u.ativo;
    $('#titulo-form-usuario').textContent = `Editando ${u.nome}`;
    $('#btn-cancelar-usuario').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (botao.dataset.acao === 'excluir-usuario') {
    if (!confirm(`Excluir ${u.nome}? Todas as férias dessa pessoa também serão apagadas.\n\nDica: para manter o histórico, edite e desmarque "Ativo".`)) return;
    try {
      await api(`/api/usuarios/${u.id}`, { method: 'DELETE' });
      await carregarDados();
    } catch (err) {
      alert(err.message);
    }
  }
});

// ================== Setores (RH) ==================
const formSetor = $('#form-setor');

function renderSetores() {
  $('#tabela-setores').innerHTML = estado.setores.length
    ? estado.setores
        .map(
          (s) => `<tr>
        <td>${esc(s.nome)}</td>
        <td>${esc(s.lideres) || '<span class="sutil">Sem líder</span>'}</td>
        <td>${s.total_usuarios}</td>
        <td class="acoes">
          <button class="link" data-acao="editar-setor" data-id="${s.id}">Editar</button>
          <button class="link perigo" data-acao="excluir-setor" data-id="${s.id}">Excluir</button>
        </td>
      </tr>`
        )
        .join('')
    : '<tr><td colspan="4" class="vazio">Nenhum setor cadastrado.</td></tr>';
}

function limparFormSetor() {
  formSetor.reset();
  formSetor.editando_id.value = '';
  $('#titulo-form-setor').textContent = 'Novo setor';
  $('#btn-cancelar-setor').hidden = true;
}

$('#btn-cancelar-setor').addEventListener('click', limparFormSetor);

formSetor.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = formSetor.editando_id.value;
  try {
    await api(id ? `/api/setores/${id}` : '/api/setores', {
      method: id ? 'PUT' : 'POST',
      body: { nome: formSetor.nome.value },
    });
    mensagem($('#msg-setor'), id ? 'Setor atualizado.' : 'Setor cadastrado.', 'ok');
    limparFormSetor();
    await carregarDados();
  } catch (err) {
    mensagem($('#msg-setor'), err.message);
  }
});

$('#tabela-setores').addEventListener('click', async (e) => {
  const botao = e.target.closest('button[data-acao]');
  if (!botao) return;
  const s = estado.setores.find((x) => x.id === Number(botao.dataset.id));
  if (!s) return;

  if (botao.dataset.acao === 'editar-setor') {
    formSetor.editando_id.value = s.id;
    formSetor.nome.value = s.nome;
    $('#titulo-form-setor').textContent = `Editando ${s.nome}`;
    $('#btn-cancelar-setor').hidden = false;
  }

  if (botao.dataset.acao === 'excluir-setor') {
    if (!confirm(`Excluir o setor ${s.nome}?`)) return;
    try {
      await api(`/api/setores/${s.id}`, { method: 'DELETE' });
      await carregarDados();
    } catch (err) {
      alert(err.message);
    }
  }
});

// ================== Minha conta ==================
$('#form-senha').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.nova_senha.value !== f.confirmar.value) {
    return mensagem($('#msg-senha'), 'A confirmação não confere com a nova senha.');
  }
  try {
    await api('/api/minha-senha', {
      method: 'PUT',
      body: { senha_atual: f.senha_atual.value, nova_senha: f.nova_senha.value },
    });
    f.reset();
    mensagem($('#msg-senha'), 'Senha alterada com sucesso.', 'ok');
  } catch (err) {
    mensagem($('#msg-senha'), err.message);
  }
});

// ================== Início ==================
(async () => {
  try {
    estado.usuario = await api('/api/me');
    await iniciarApp();
  } catch {
    mostrarLogin();
  }
})();
