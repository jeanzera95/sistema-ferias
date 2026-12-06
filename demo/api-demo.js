'use strict';
// =====================================================================
// MODO DEMONSTRAÇÃO (GitHub Pages)
// O GitHub Pages não roda Node.js, então este arquivo faz o papel do
// servidor dentro do próprio navegador: ele intercepta as chamadas
// para /api/... e responde usando dados guardados no localStorage.
// As mesmas regras de src/routes/*.js são aplicadas aqui.
// Cada visitante tem os próprios dados (ficam só no navegador dele).
// =====================================================================
(() => {
  const CHAVE = 'sistema-ferias-demo-v1';
  const DIAS_MINIMO = 5;
  const DIAS_MAXIMO = 30;
  const DATA_MINIMA = '2020-01-01';
  const DATA_MAXIMA = '2050-12-31';
  const PERFIS = ['admin', 'lider', 'funcionario'];

  // ---------- utilidades ----------
  const hojeISO = (deslocDias = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + deslocDias);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const agora = () => `${hojeISO()} ${new Date().toTimeString().slice(0, 8)}`;
  const diasEntre = (ini, fim) => Math.round((Date.parse(fim) - Date.parse(ini)) / 86400000) + 1;
  const comparar = (a, b) => String(a).localeCompare(String(b), 'pt-BR');

  async function hash(senha) {
    const bytes = new TextEncoder().encode('ferias-demo:' + senha);
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function dataValida(texto) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
    const d = new Date(texto + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texto;
  }

  // ---------- "banco de dados" ----------
  async function dadosIniciais() {
    const s = await hash('123456');
    const a = await hash('admin123');
    const db = {
      seq: { setores: 2, usuarios: 6, ferias: 0 },
      sessao: null,
      setores: [{ id: 1, nome: 'TI' }, { id: 2, nome: 'Financeiro' }],
      usuarios: [
        { id: 1, nome: 'RH Administrador', login: 'rh', senha_hash: a, perfil: 'admin', setor_id: null, ativo: 1, data_admissao: '2018-02-01' },
        { id: 2, nome: 'Marcos (Líder TI)', login: 'marcos', senha_hash: s, perfil: 'lider', setor_id: 1, ativo: 1, data_admissao: '2019-05-13' },
        { id: 3, nome: 'Ana Souza', login: 'ana', senha_hash: s, perfil: 'funcionario', setor_id: 1, ativo: 1, data_admissao: '2022-03-10' },
        { id: 4, nome: 'Bruno Lima', login: 'bruno', senha_hash: s, perfil: 'funcionario', setor_id: 1, ativo: 1, data_admissao: '2024-08-01' },
        { id: 5, nome: 'Paula (Líder Financeiro)', login: 'paula', senha_hash: s, perfil: 'lider', setor_id: 2, ativo: 1, data_admissao: '2020-01-06' },
        { id: 6, nome: 'Carla Dias', login: 'carla', senha_hash: s, perfil: 'funcionario', setor_id: 2, ativo: 1, data_admissao: '2025-06-02' },
      ],
      ferias: [],
    };
    // Algumas férias de exemplo, relativas a hoje, para a demonstração não começar vazia.
    const exemplo = [
      [3, 20, 34, 'Férias de meio de ano', 2],
      [4, -5, 9, null, 2],
      [6, -60, -41, null, 5],
      [2, 45, 59, null, 1],
    ];
    for (const [usuario_id, ini, fim, observacao, lancado_por] of exemplo) {
      db.ferias.push({ id: ++db.seq.ferias, usuario_id, data_inicio: hojeISO(ini), data_fim: hojeISO(fim), observacao, lancado_por, criado_em: agora() });
    }
    return db;
  }

  let db = null;
  async function carregar() {
    if (db) return db;
    try { db = JSON.parse(localStorage.getItem(CHAVE)); } catch { db = null; }
    if (!db) { db = await dadosIniciais(); salvar(); }
    return db;
  }
  function salvar() { localStorage.setItem(CHAVE, JSON.stringify(db)); }

  const setorNome = (id) => db.setores.find((s) => s.id === id)?.nome ?? null;
  const usuarioPorId = (id) => db.usuarios.find((u) => u.id === Number(id));

  const usuarioPublico = (u) => ({
    id: u.id, nome: u.nome, login: u.login, perfil: u.perfil,
    setor_id: u.setor_id, setor: setorNome(u.setor_id), data_admissao: u.data_admissao,
  });
  const usuarioLista = (u) => ({ ...usuarioPublico(u), ativo: u.ativo });

  function feriasPublica(f) {
    const u = usuarioPorId(f.usuario_id);
    return {
      id: f.id, usuario_id: f.usuario_id, funcionario: u?.nome, setor_id: u?.setor_id ?? null,
      setor: setorNome(u?.setor_id), data_inicio: f.data_inicio, data_fim: f.data_fim,
      observacao: f.observacao, dias: diasEntre(f.data_inicio, f.data_fim),
      lancado_por: usuarioPorId(f.lancado_por)?.nome ?? null, criado_em: f.criado_em,
    };
  }

  // ---------- respostas ----------
  class Erro { constructor(status, erro) { this.status = status; this.erro = erro; } }
  const falha = (status, erro) => { throw new Erro(status, erro); };

  function logado() {
    const u = db.sessao && usuarioPorId(db.sessao);
    if (!u || !u.ativo) { db.sessao = null; falha(401, 'Faça login para continuar.'); }
    return usuarioPublico(u);
  }
  function exigirPerfil(...perfis) {
    const u = logado();
    if (!perfis.includes(u.perfil)) falha(403, 'Você não tem permissão para esta ação.');
    return u;
  }

  // ---------- rotas: auth ----------
  async function login(body) {
    const login = String(body?.login ?? '').trim().toLowerCase();
    const u = db.usuarios.find((x) => x.login === login);
    if (!u || !u.ativo || u.senha_hash !== await hash(String(body?.senha ?? ''))) {
      falha(401, 'Login ou senha inválidos.');
    }
    db.sessao = u.id;
    return usuarioPublico(u);
  }

  async function minhaSenha(body) {
    const eu = usuarioPorId(logado().id);
    if (eu.senha_hash !== await hash(String(body?.senha_atual ?? ''))) falha(400, 'A senha atual está incorreta.');
    const nova = String(body?.nova_senha ?? '');
    if (nova.length < 6) falha(400, 'A nova senha precisa ter pelo menos 6 caracteres.');
    eu.senha_hash = await hash(nova);
    return { ok: true };
  }

  // ---------- rotas: férias ----------
  function listarFerias() {
    const u = logado();
    let lista = db.ferias;
    if (u.perfil === 'lider') lista = lista.filter((f) => usuarioPorId(f.usuario_id)?.setor_id === u.setor_id);
    else if (u.perfil === 'funcionario') lista = lista.filter((f) => f.usuario_id === u.id);
    return lista.map(feriasPublica).sort((a, b) => comparar(b.data_inicio, a.data_inicio));
  }

  function podeGerenciar(eu, alvo) {
    if (eu.perfil === 'admin') return true;
    if (eu.perfil === 'lider') return eu.setor_id != null && alvo.setor_id === eu.setor_id && alvo.perfil === 'funcionario';
    return false;
  }

  function validarFerias(body, idIgnorado = null) {
    const d = {
      usuario_id: Number(body?.usuario_id),
      data_inicio: String(body?.data_inicio ?? ''),
      data_fim: String(body?.data_fim ?? ''),
      observacao: String(body?.observacao ?? '').trim() || null,
    };
    if (!d.usuario_id) falha(400, 'Selecione o funcionário.');
    if (!dataValida(d.data_inicio) || !dataValida(d.data_fim)) falha(400, 'Datas inválidas.');
    if (d.data_inicio < DATA_MINIMA || d.data_fim > DATA_MAXIMA) {
      falha(400, `As datas precisam estar entre ${DATA_MINIMA.slice(0, 4)} e ${DATA_MAXIMA.slice(0, 4)}.`);
    }
    if (d.data_fim < d.data_inicio) falha(400, 'A data final não pode ser antes da data inicial.');
    const dias = diasEntre(d.data_inicio, d.data_fim);
    if (dias < DIAS_MINIMO) falha(400, `O período precisa ter pelo menos ${DIAS_MINIMO} dias.`);
    if (dias > DIAS_MAXIMO) falha(400, `O período não pode passar de ${DIAS_MAXIMO} dias.`);
    const c = db.ferias.find((f) => f.usuario_id === d.usuario_id && f.data_inicio <= d.data_fim && f.data_fim >= d.data_inicio && f.id !== idIgnorado);
    if (c) {
      const br = (iso) => iso.split('-').reverse().join('/');
      falha(400, `Este período conflita com férias já lançadas (${br(c.data_inicio)} a ${br(c.data_fim)}).`);
    }
    return d;
  }

  function criarFerias(body) {
    const eu = exigirPerfil('admin', 'lider');
    const alvo = usuarioPorId(body?.usuario_id);
    if (!alvo || !alvo.ativo) falha(404, 'Funcionário não encontrado.');
    if (!podeGerenciar(eu, alvo)) falha(403, 'Você só pode lançar férias para funcionários do seu setor.');
    const d = validarFerias(body);
    const f = { id: ++db.seq.ferias, ...d, lancado_por: eu.id, criado_em: agora() };
    db.ferias.push(f);
    return [201, feriasPublica(f)];
  }

  function editarFerias(id, body) {
    const eu = exigirPerfil('admin', 'lider');
    const f = db.ferias.find((x) => x.id === id);
    if (!f) falha(404, 'Férias não encontradas.');
    const novoDono = usuarioPorId(body?.usuario_id);
    if (!novoDono) falha(404, 'Funcionário não encontrado.');
    if (!podeGerenciar(eu, usuarioPorId(f.usuario_id)) || !podeGerenciar(eu, novoDono)) {
      falha(403, 'Você não tem permissão para alterar estas férias.');
    }
    Object.assign(f, validarFerias(body, id));
    return feriasPublica(f);
  }

  function excluirFerias(id) {
    const eu = exigirPerfil('admin', 'lider');
    const f = db.ferias.find((x) => x.id === id);
    if (!f) falha(404, 'Férias não encontradas.');
    if (!podeGerenciar(eu, usuarioPorId(f.usuario_id))) falha(403, 'Você não tem permissão para excluir estas férias.');
    db.ferias = db.ferias.filter((x) => x.id !== id);
    return [204, null];
  }

  // ---------- rotas: usuários ----------
  function listarUsuarios() {
    const eu = exigirPerfil('admin', 'lider');
    const lista = eu.perfil === 'admin' ? db.usuarios : db.usuarios.filter((u) => u.setor_id === eu.setor_id);
    return lista.map(usuarioLista).sort((a, b) => comparar(a.nome, b.nome));
  }

  function validarUsuario(body, { novo, eu }) {
    const d = {
      nome: String(body?.nome ?? '').trim(),
      login: String(body?.login ?? '').trim().toLowerCase(),
      senha: String(body?.senha ?? ''),
      perfil: String(body?.perfil ?? ''),
      setor_id: body?.setor_id ? Number(body.setor_id) : null,
      ativo: body?.ativo === false || body?.ativo === 0 ? 0 : 1,
      data_admissao: String(body?.data_admissao ?? '').trim() || null,
    };
    if (eu.perfil === 'lider') { d.perfil = 'funcionario'; d.setor_id = eu.setor_id; }
    if (!d.nome) falha(400, 'Informe o nome.');
    if (!/^[a-z0-9._-]{3,}$/.test(d.login)) falha(400, 'O login precisa ter 3+ caracteres (letras, números, ponto, hífen ou _).');
    if (!PERFIS.includes(d.perfil)) falha(400, 'Perfil inválido.');
    if (d.perfil !== 'admin' && !d.setor_id) falha(400, 'Líderes e funcionários precisam de um setor.');
    if (d.setor_id && !db.setores.some((s) => s.id === d.setor_id)) falha(400, 'Setor não encontrado.');
    if (d.perfil !== 'admin' && !d.data_admissao) falha(400, 'Informe a data de admissão (entrada na empresa).');
    if (d.data_admissao && (!dataValida(d.data_admissao) || d.data_admissao < '1950-01-01' || d.data_admissao > '2050-12-31')) {
      falha(400, 'Data de admissão inválida.');
    }
    if ((novo || d.senha) && d.senha.length < 6) falha(400, 'A senha precisa ter pelo menos 6 caracteres.');
    return d;
  }

  async function criarUsuario(body) {
    const eu = exigirPerfil('admin', 'lider');
    if (eu.perfil === 'lider' && !eu.setor_id) falha(403, 'Você não está vinculado a nenhum setor.');
    const d = validarUsuario(body, { novo: true, eu });
    if (db.usuarios.some((u) => u.login === d.login)) falha(409, 'Já existe um usuário com esse login.');
    const u = { id: ++db.seq.usuarios, nome: d.nome, login: d.login, senha_hash: await hash(d.senha), perfil: d.perfil, setor_id: d.setor_id, ativo: d.ativo, data_admissao: d.data_admissao };
    db.usuarios.push(u);
    return [201, usuarioLista(u)];
  }

  async function editarUsuario(id, body) {
    const eu = exigirPerfil('admin', 'lider');
    const alvo = usuarioPorId(id);
    if (!alvo) falha(404, 'Usuário não encontrado.');
    if (eu.perfil === 'lider' && (alvo.perfil !== 'funcionario' || alvo.setor_id == null || alvo.setor_id !== eu.setor_id)) {
      falha(403, 'Você só pode editar funcionários do seu setor.');
    }
    const d = validarUsuario(body, { novo: false, eu });
    if (id === eu.id && (d.perfil !== 'admin' || !d.ativo)) falha(400, 'Você não pode remover o seu próprio acesso de administrador.');
    if (db.usuarios.some((u) => u.login === d.login && u.id !== id)) falha(409, 'Já existe um usuário com esse login.');
    Object.assign(alvo, { nome: d.nome, login: d.login, perfil: d.perfil, setor_id: d.setor_id, ativo: d.ativo, data_admissao: d.data_admissao });
    if (d.senha) alvo.senha_hash = await hash(d.senha);
    return usuarioLista(alvo);
  }

  function excluirUsuario(id) {
    const eu = exigirPerfil('admin');
    if (id === eu.id) falha(400, 'Você não pode excluir a si mesmo.');
    if (!usuarioPorId(id)) falha(404, 'Usuário não encontrado.');
    db.usuarios = db.usuarios.filter((u) => u.id !== id);
    db.ferias = db.ferias.filter((f) => f.usuario_id !== id); // ON DELETE CASCADE
    for (const f of db.ferias) if (f.lancado_por === id) f.lancado_por = null; // ON DELETE SET NULL
    return [204, null];
  }

  // ---------- rotas: setores ----------
  function listarSetores() {
    logado();
    return db.setores
      .map((s) => {
        const ativos = db.usuarios.filter((u) => u.setor_id === s.id && u.ativo);
        const lideres = ativos.filter((u) => u.perfil === 'lider').map((u) => u.nome).join(', ') || null;
        return { id: s.id, nome: s.nome, lideres, total_usuarios: ativos.length };
      })
      .sort((a, b) => comparar(a.nome, b.nome));
  }

  function salvarSetor(id, body) {
    exigirPerfil('admin');
    const nome = String(body?.nome ?? '').trim();
    if (!nome) falha(400, 'Informe o nome do setor.');
    if (db.setores.some((s) => s.nome === nome && s.id !== id)) falha(409, 'Já existe um setor com esse nome.');
    if (id == null) {
      const s = { id: ++db.seq.setores, nome };
      db.setores.push(s);
      return [201, s];
    }
    const s = db.setores.find((x) => x.id === id);
    if (!s) falha(404, 'Setor não encontrado.');
    s.nome = nome;
    return { id, nome };
  }

  function excluirSetor(id) {
    exigirPerfil('admin');
    if (db.usuarios.some((u) => u.setor_id === id)) {
      falha(409, 'Este setor ainda tem usuários. Mova-os para outro setor antes de excluir.');
    }
    if (!db.setores.some((s) => s.id === id)) falha(404, 'Setor não encontrado.');
    db.setores = db.setores.filter((s) => s.id !== id);
    return [204, null];
  }

  // ---------- roteador ----------
  async function rotear(metodo, caminho, body) {
    const m = caminho.match(/^\/api\/(ferias|usuarios|setores)(?:\/(\d+))?$/);
    const id = m?.[2] ? Number(m[2]) : null;
    const rota = m ? `${metodo} ${m[1]}${m[2] ? '/:id' : ''}` : `${metodo} ${caminho}`;
    switch (rota) {
      case 'POST /api/login': return login(body);
      case 'POST /api/logout': db.sessao = null; return [204, null];
      case 'GET /api/me': return logado();
      case 'PUT /api/minha-senha': return minhaSenha(body);
      case 'GET ferias': return listarFerias();
      case 'POST ferias': return criarFerias(body);
      case 'PUT ferias/:id': return editarFerias(id, body);
      case 'DELETE ferias/:id': return excluirFerias(id);
      case 'GET usuarios': return listarUsuarios();
      case 'POST usuarios': return criarUsuario(body);
      case 'PUT usuarios/:id': return editarUsuario(id, body);
      case 'DELETE usuarios/:id': return excluirUsuario(id);
      case 'GET setores': return listarSetores();
      case 'POST setores': return salvarSetor(null, body);
      case 'PUT setores/:id': return salvarSetor(id, body);
      case 'DELETE setores/:id': return excluirSetor(id);
      default: falha(404, 'Rota não encontrada.');
    }
  }

  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (url, opcoes = {}) => {
    const caminho = typeof url === 'string' ? url : url.url;
    if (!caminho.startsWith('/api/')) return fetchOriginal(url, opcoes);
    await carregar();
    const metodo = (opcoes.method || 'GET').toUpperCase();
    let status = 200;
    let dados;
    try {
      const body = opcoes.body ? JSON.parse(opcoes.body) : undefined;
      const r = await rotear(metodo, caminho, body);
      if (Array.isArray(r) && typeof r[0] === 'number' && r.length === 2) [status, dados] = r;
      else dados = r;
      salvar();
    } catch (e) {
      if (!(e instanceof Erro)) { console.error(e); e = new Erro(500, 'Erro interno.'); }
      status = e.status;
      dados = { erro: e.erro };
      salvar();
    }
    if (status === 204) return new Response(null, { status });
    return new Response(JSON.stringify(dados), { status, headers: { 'Content-Type': 'application/json' } });
  };

  // ---------- aviso de demonstração na tela de login ----------
  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('form-login');
    if (!form) return;
    const aviso = document.createElement('div');
    aviso.className = 'demo-aviso';
    aviso.innerHTML = `
      <strong>Versão de demonstração</strong>
      <p>Os dados ficam salvos só no seu navegador. Use um destes logins:</p>
      <table>
        <tr><td><code>rh</code></td><td><code>admin123</code></td><td>RH (Administrador)</td></tr>
        <tr><td><code>marcos</code></td><td><code>123456</code></td><td>Líder · TI</td></tr>
        <tr><td><code>ana</code></td><td><code>123456</code></td><td>Funcionária · TI</td></tr>
        <tr><td><code>paula</code></td><td><code>123456</code></td><td>Líder · Financeiro</td></tr>
      </table>
      <button type="button" class="secundario" id="demo-restaurar">Restaurar dados de exemplo</button>`;
    form.appendChild(aviso);
    aviso.querySelectorAll('tr').forEach((tr) => {
      tr.style.cursor = 'pointer';
      tr.title = 'Clique para preencher';
      tr.addEventListener('click', () => {
        const [l, s] = tr.querySelectorAll('code');
        form.login.value = l.textContent;
        form.senha.value = s.textContent;
      });
    });
    document.getElementById('demo-restaurar').addEventListener('click', () => {
      if (!confirm('Apagar tudo o que você fez nesta demonstração e voltar aos dados de exemplo?')) return;
      localStorage.removeItem(CHAVE);
      location.reload();
    });
  });
})();
