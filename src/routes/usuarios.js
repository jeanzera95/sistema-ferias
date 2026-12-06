// Usuários:
//  - RH (admin): vê, cadastra, edita e exclui todos.
//  - Líder: vê apenas as pessoas do próprio setor (para lançar férias).
//  - Funcionário: sem acesso a esta lista.
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { exigirPerfil } = require('../auth');

const PERFIS = ['admin', 'lider', 'funcionario'];

const SELECT_USUARIOS = `
  SELECT u.id, u.nome, u.login, u.perfil, u.setor_id, s.nome AS setor, u.ativo
  FROM usuarios u
  LEFT JOIN setores s ON s.id = u.setor_id`;

router.get('/', exigirPerfil('admin', 'lider'), (req, res) => {
  if (req.usuario.perfil === 'admin') {
    return res.json(db.prepare(`${SELECT_USUARIOS} ORDER BY u.nome`).all());
  }
  res.json(db.prepare(`${SELECT_USUARIOS} WHERE u.setor_id = ? ORDER BY u.nome`).all(req.usuario.setor_id));
});

function validar(body, { novo }) {
  const dados = {
    nome: String(body?.nome ?? '').trim(),
    login: String(body?.login ?? '').trim().toLowerCase(),
    senha: String(body?.senha ?? ''),
    perfil: String(body?.perfil ?? ''),
    setor_id: body?.setor_id ? Number(body.setor_id) : null,
    ativo: body?.ativo === false || body?.ativo === 0 ? 0 : 1,
  };
  if (!dados.nome) return { erro: 'Informe o nome.' };
  if (!/^[a-z0-9._-]{3,}$/.test(dados.login)) {
    return { erro: 'O login precisa ter 3+ caracteres (letras, números, ponto, hífen ou _).' };
  }
  if (!PERFIS.includes(dados.perfil)) return { erro: 'Perfil inválido.' };
  if (dados.perfil !== 'admin' && !dados.setor_id) return { erro: 'Líderes e funcionários precisam de um setor.' };
  if (dados.setor_id && !db.prepare('SELECT 1 FROM setores WHERE id = ?').get(dados.setor_id)) {
    return { erro: 'Setor não encontrado.' };
  }
  if ((novo || dados.senha) && dados.senha.length < 6) return { erro: 'A senha precisa ter pelo menos 6 caracteres.' };
  return { dados };
}

function tratarLoginDuplicado(e, res) {
  if (String(e.message).includes('UNIQUE')) {
    res.status(409).json({ erro: 'Já existe um usuário com esse login.' });
    return true;
  }
  return false;
}

router.post('/', exigirPerfil('admin'), (req, res) => {
  const { erro, dados } = validar(req.body, { novo: true });
  if (erro) return res.status(400).json({ erro });
  try {
    const r = db
      .prepare('INSERT INTO usuarios (nome, login, senha_hash, perfil, setor_id, ativo) VALUES (?, ?, ?, ?, ?, ?)')
      .run(dados.nome, dados.login, bcrypt.hashSync(dados.senha, 10), dados.perfil, dados.setor_id, dados.ativo);
    res.status(201).json(db.prepare(`${SELECT_USUARIOS} WHERE u.id = ?`).get(Number(r.lastInsertRowid)));
  } catch (e) {
    if (!tratarLoginDuplicado(e, res)) throw e;
  }
});

router.put('/:id', exigirPerfil('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM usuarios WHERE id = ?').get(id)) {
    return res.status(404).json({ erro: 'Usuário não encontrado.' });
  }
  const { erro, dados } = validar(req.body, { novo: false });
  if (erro) return res.status(400).json({ erro });

  if (id === req.usuario.id && (dados.perfil !== 'admin' || !dados.ativo)) {
    return res.status(400).json({ erro: 'Você não pode remover o seu próprio acesso de administrador.' });
  }

  try {
    db.prepare('UPDATE usuarios SET nome = ?, login = ?, perfil = ?, setor_id = ?, ativo = ? WHERE id = ?').run(
      dados.nome, dados.login, dados.perfil, dados.setor_id, dados.ativo, id
    );
    if (dados.senha) {
      db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(bcrypt.hashSync(dados.senha, 10), id);
    }
    res.json(db.prepare(`${SELECT_USUARIOS} WHERE u.id = ?`).get(id));
  } catch (e) {
    if (!tratarLoginDuplicado(e, res)) throw e;
  }
});

router.delete('/:id', exigirPerfil('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.usuario.id) return res.status(400).json({ erro: 'Você não pode excluir a si mesmo.' });
  const r = db.prepare('DELETE FROM usuarios WHERE id = ?').run(id);
  if (r.changes === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  res.status(204).end();
});

module.exports = router;
