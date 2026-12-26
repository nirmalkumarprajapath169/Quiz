process.env.JWT_SECRET = 'test-secret-key-with-at-least-32-characters';
const request = require('supertest');
import { describe, expect, it } from 'vitest';
const { createApp } = require('./app');

describe('API basics', () => {
  const app = createApp();
  it('reports health', async () => { const response = await request(app).get('/api/health'); expect(response.status).toBe(200); expect(response.body.ok).toBe(true); });
  it('protects quiz management routes', async () => { const response = await request(app).get('/api/quizzes'); expect(response.status).toBe(401); });
  it('validates login input', async () => { const response = await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: '' }); expect(response.status).toBe(400); expect(response.body.error).toBeTruthy(); });
});
