// Setores: só o RH (admin) cadastra, edita e exclui.
const router = require('express').Router();
const db = require('../db');
const { exigirLogin, exigirPerfil } = require('../auth');

router.get('/', exigirLogin, (req, res) => {
  const setores = db
    .prepare(
      `SELECT s.id, s.nome,
         (SELECT group_concat(nome, ', ') FROM usuarios
           WHERE setor_id = s.id AND perfil = 'lider' AND ativo = 1) AS lideres,
         (SELECT COUNT(*) FROM usuarios WHERE setor_id = s.id AND ativo = 1) AS total_usuarios
       FROM setores s
       ORDER BY s.nome`
    )
    .all();
  res.json(setores);
});

router.post('/', exigirPerfil('admin'), (req, res) => {
  const nome = String(req.body?.nome ?? '').trim();
  if (!nome) return res.status(400).json({ erro: 'Informe o nome do setor.' });
  try {
    const r = db.prepare('INSERT INTO setores (nome) VALUES (?)').run(nome);
    res.status(201).json({ id: Number(r.lastInsertRowid), nome });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ erro: 'Já existe um setor com esse nome.' });
    throw e;
  }
});

router.put('/:id', exigirPerfil('admin'), (req, res) => {
  const nome = String(req.body?.nome ?? '').trim();
  if (!nome) return res.status(400).json({ erro: 'Informe o nome do setor.' });
  try {
    const r = db.prepare('UPDATE setores SET nome = ? WHERE id = ?').run(nome, Number(req.params.id));
    if (r.changes === 0) return res.status(404).json({ erro: 'Setor não encontrado.' });
    res.json({ id: Number(req.params.id), nome });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ erro: 'Já existe um setor com esse nome.' });
    throw e;
  }
});

router.delete('/:id', exigirPerfil('admin'), (req, res) => {
  const id = Number(req.params.id);
  const { total } = db.prepare('SELECT COUNT(*) AS total FROM usuarios WHERE setor_id = ?').get(id);
  if (total > 0) {
    return res.status(409).json({ erro: 'Este setor ainda tem usuários. Mova-os para outro setor antes de excluir.' });
  }
  const r = db.prepare('DELETE FROM setores WHERE id = ?').run(id);
  if (r.changes === 0) return res.status(404).json({ erro: 'Setor não encontrado.' });
  res.status(204).end();
});

module.exports = router;
