const express = require('express');
const session = require('express-session');
const path = require('node:path');
const crypto = require('node:crypto');

require('./db'); // cria as tabelas e os dados de exemplo
const { carregarUsuario } = require('./auth');

const app = express();

app.use(express.json());
app.use(
  session({
    // Em produção, defina a variável de ambiente SESSION_SECRET.
    // Sem ela, um segredo aleatório é gerado e todos saem do sistema ao reiniciar.
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 }, // 8 horas
  })
);
app.use(carregarUsuario);

app.use('/api', require('./routes/auth'));
app.use('/api/setores', require('./routes/setores'));
app.use('/api/usuarios', require('./routes/usuarios'));
app.use('/api/ferias', require('./routes/ferias'));

app.use(express.static(path.join(__dirname, '..', 'public')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ erro: 'Erro interno do servidor.' });
});

const PORTA = process.env.PORT || 3000;
app.listen(PORTA, () => {
  console.log(`Sistema de férias rodando em http://localhost:${PORTA}`);
});
