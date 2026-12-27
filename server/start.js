// Lanzador multiplataforma (Windows / Linux / macOS) para modo producción
process.env.NODE_ENV = 'production';
await import('./index.js');
