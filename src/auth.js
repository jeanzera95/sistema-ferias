// Middlewares de autenticação e de permissão por perfil.
const db = require('./db');

const buscarUsuarioLogado = db.prepare(`
  SELECT u.id, u.nome, u.login, u.perfil, u.setor_id, s.nome AS setor, u.data_admissao
  FROM usuarios u
  LEFT JOIN setores s ON s.id = u.setor_id
  WHERE u.id = ? AND u.ativo = 1
`);

// Recarrega o usuário do banco a cada requisição: se o RH desativar alguém
// ou trocar o perfil, a mudança vale na hora.
function carregarUsuario(req, res, next) {
  const id = req.session?.usuarioId;
  if (id) {
    const usuario = buscarUsuarioLogado.get(id);
    if (usuario) req.usuario = usuario;
    else delete req.session.usuarioId;
  }
  next();
}

function exigirLogin(req, res, next) {
  if (!req.usuario) return res.status(401).json({ erro: 'Faça login para continuar.' });
  next();
}

function exigirPerfil(...perfis) {
  return (req, res, next) => {
    if (!req.usuario) return res.status(401).json({ erro: 'Faça login para continuar.' });
    if (!perfis.includes(req.usuario.perfil)) {
      return res.status(403).json({ erro: 'Você não tem permissão para esta ação.' });
    }
    next();
  };
}

module.exports = { carregarUsuario, exigirLogin, exigirPerfil };
