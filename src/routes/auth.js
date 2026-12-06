const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { exigirLogin } = require('../auth');

// POST /api/login  { login, senha }
router.post('/login', (req, res, next) => {
  const login = String(req.body?.login ?? '').trim().toLowerCase();
  const senha = String(req.body?.senha ?? '');

  const usuario = db
    .prepare('SELECT id, senha_hash, ativo FROM usuarios WHERE login = ?')
    .get(login);

  if (!usuario || !usuario.ativo || !bcrypt.compareSync(senha, usuario.senha_hash)) {
    return res.status(401).json({ erro: 'Login ou senha inválidos.' });
  }

  // Gera uma sessão nova no login (evita fixação de sessão).
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.usuarioId = usuario.id;
    req.session.save((err2) => {
      if (err2) return next(err2);
      res.json(dadosPublicos(usuario.id));
    });
  });
});

// POST /api/logout
router.post('/logout', (req, res) => {
  req.session.destroy(() => res.status(204).end());
});

// GET /api/me  -> quem está logado
router.get('/me', exigirLogin, (req, res) => {
  res.json(req.usuario);
});

// PUT /api/minha-senha  { senha_atual, nova_senha }
router.put('/minha-senha', exigirLogin, (req, res) => {
  const senhaAtual = String(req.body?.senha_atual ?? '');
  const novaSenha = String(req.body?.nova_senha ?? '');

  const { senha_hash } = db.prepare('SELECT senha_hash FROM usuarios WHERE id = ?').get(req.usuario.id);
  if (!bcrypt.compareSync(senhaAtual, senha_hash)) {
    return res.status(400).json({ erro: 'A senha atual está incorreta.' });
  }
  if (novaSenha.length < 6) {
    return res.status(400).json({ erro: 'A nova senha precisa ter pelo menos 6 caracteres.' });
  }
  db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(bcrypt.hashSync(novaSenha, 10), req.usuario.id);
  res.json({ ok: true });
});

function dadosPublicos(id) {
  return db
    .prepare(
      `SELECT u.id, u.nome, u.login, u.perfil, u.setor_id, s.nome AS setor, u.data_admissao
       FROM usuarios u LEFT JOIN setores s ON s.id = u.setor_id WHERE u.id = ?`
    )
    .get(id);
}

module.exports = router;
