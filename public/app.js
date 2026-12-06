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
  if (u.perfil === 'admin') abas.push(['usuarios', 'Usuários'], ['setores', 'Setores']);
  abas.push(['conta', 'Minha conta']);
  $('#abas').innerHTML = abas.map(([id, t]) => `<button data-aba="${id}">${esc(t)}</button>`).join('');
  $('#titulo-lista-ferias').textContent = tituloFerias;

  // Funcionário só visualiza; líder e RH lançam férias.
  $('#painel-lancar').hidden = u.perfil === 'funcionario';

  limparFormFerias();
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
  if (perfil === 'admin') {
    renderUsuarios();
    renderSetores();
    renderSelectSetores();
  }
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
}
formFerias.data_inicio.addEventListener('change', atualizarDiasCalculados);
formFerias.data_fim.addEventListener('change', atualizarDiasCalculados);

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

// ================== Usuários (RH) ==================
const formUsuario = $('#form-usuario');

function renderSelectSetores() {
  formUsuario.setor_id.innerHTML =
    '<option value="">— Sem setor —</option>' +
    estado.setores.map((s) => `<option value="${s.id}">${esc(s.nome)}</option>`).join('');
}

function renderUsuarios() {
  $('#tabela-usuarios').innerHTML = estado.usuarios
    .map(
      (u) => `<tr>
        <td>${esc(u.nome)}</td>
        <td>${esc(u.login)}</td>
        <td>${esc(PERFIS[u.perfil])}</td>
        <td>${esc(u.setor) || '—'}</td>
        <td><span class="etiqueta ${u.ativo ? 'ativo' : 'inativo'}">${u.ativo ? 'Ativo' : 'Inativo'}</span></td>
        <td class="acoes">
          <button class="link" data-acao="editar-usuario" data-id="${u.id}">Editar</button>
          ${u.id === estado.usuario.id ? '' : `<button class="link perigo" data-acao="excluir-usuario" data-id="${u.id}">Excluir</button>`}
        </td>
      </tr>`
    )
    .join('');
}

function limparFormUsuario() {
  formUsuario.reset();
  formUsuario.editando_id.value = '';
  formUsuario.senha.placeholder = '';
  formUsuario.senha.required = true;
  $('#titulo-form-usuario').textContent = 'Novo usuário';
  $('#btn-cancelar-usuario').hidden = true;
}
limparFormUsuario();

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
  };
  try {
    await api(id ? `/api/usuarios/${id}` : '/api/usuarios', { method: id ? 'PUT' : 'POST', body });
    mensagem($('#msg-usuario'), id ? 'Usuário atualizado.' : 'Usuário cadastrado.', 'ok');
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

  if (botao.dataset.acao === 'editar-usuario') {
    formUsuario.editando_id.value = u.id;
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
