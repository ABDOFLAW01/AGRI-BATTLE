import 'reflect-metadata'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'agri-battle-arena-'))
process.env.AGRI_BATTLE_DB = join(temporaryDirectory, 'arena.sqlite')
delete process.env.DATABASE_URL
process.env.FOUNDER_SETUP_SECRET = 'test-only-arena-secret'

const [{ NestFactory }, { ValidationPipe }, { AppModule }] = await Promise.all([
  import('@nestjs/core'),
  import('@nestjs/common'),
  import('../src/app.module'),
])
const app = await NestFactory.create(AppModule, { logger: ['error'] })
app.useGlobalPipes(new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
}))
await app.listen(0, '127.0.0.1')
const address = app.getHttpServer().address() as AddressInfo | null
if (!address || typeof address === 'string') {
  throw new Error('Test server did not bind to a TCP port.')
}

const baseUrl = `http://127.0.0.1:${address.port}`
let playerCookie = ''
let founderCookie = ''

after(async () => {
  await app.close()
  rmSync(temporaryDirectory, { recursive: true, force: true })
})

test('question bank is founder-only and practice answers are server-graded', async () => {
  const anonymousAdminResponse = await fetch(`${baseUrl}/api/admin/questions`)
  assert.equal(anonymousAdminResponse.status, 401)

  const playerResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'arena-player@example.test',
      displayName: 'Arena Player',
      phoneNumber: '+20105550104',
      password: 'a-strong-arena-password',
    }),
  })
  assert.equal(playerResponse.status, 201)
  const playerAccount = await playerResponse.json() as { user: { id: string } }
  const playerId = playerAccount.user.id
  playerCookie = playerResponse.headers.get('set-cookie')!.split(';', 1)[0]

  const emptyStart = await fetch(`${baseUrl}/api/quiz/start`, {
    method: 'POST',
    headers: { Cookie: playerCookie },
  })
  assert.equal(emptyStart.status, 409)

  const unauthorizedCreate = await fetch(`${baseUrl}/api/admin/questions`, {
    method: 'POST',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: 'A question with choices',
      subject: 'Botany',
      difficulty: 'easy',
      choices: ['A', 'B'],
      correctIndex: 0,
    }),
  })
  assert.equal(unauthorizedCreate.status, 401)

  const founderResponse = await fetch(`${baseUrl}/api/auth/founder/bootstrap`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-founder-setup-secret': 'test-only-arena-secret',
    },
    body: JSON.stringify({
      email: 'founder@example.test',
      password: 'a-strong-founder-password',
    }),
  })
  assert.equal(founderResponse.status, 201)
  founderCookie = founderResponse.headers.get('set-cookie')!.split(';', 1)[0]

  const createQuestion = await fetch(`${baseUrl}/api/admin/questions`, {
    method: 'POST',
    headers: { Cookie: founderCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: 'Which part of a plant absorbs water?',
      subject: 'Botany',
      difficulty: 'easy',
      choices: ['Root', 'Flower', 'Fruit', 'Seed'],
      correctIndex: 0,
    }),
  })
  assert.equal(createQuestion.status, 201)
  const createdBody = await createQuestion.json() as {
    question: { id: string; correctIndex: number }
  }
  assert.equal(createdBody.question.correctIndex, 0)

  const start = await fetch(`${baseUrl}/api/quiz/start`, {
    method: 'POST',
    headers: { Cookie: playerCookie },
  })
  assert.equal(start.status, 201)
  const startBody = await start.json() as {
    runId: string
    question: { id: string; choices: string[]; correctIndex?: number }
    scoreAffectsRanking: boolean
  }
  assert.equal(startBody.scoreAffectsRanking, false)
  assert.equal('correctIndex' in startBody.question, false)
  assert.deepEqual(startBody.question.choices, ['Root', 'Flower', 'Fruit', 'Seed'])

  const submit = await fetch(`${baseUrl}/api/quiz/${startBody.runId}/answer`, {
    method: 'POST',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ questionId: startBody.question.id, selectedIndex: 0 }),
  })
  assert.equal(submit.status, 201)
  const result = await submit.json() as {
    correct: boolean
    completed: boolean
    score: number
    scoreAffectsRanking: boolean
  }
  assert.equal(result.correct, true)
  assert.equal(result.completed, true)
  assert.equal(result.score, 1)
  assert.equal(result.scoreAffectsRanking, false)

  const duplicateSubmit = await fetch(`${baseUrl}/api/quiz/${startBody.runId}/answer`, {
    method: 'POST',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ questionId: startBody.question.id, selectedIndex: 0 }),
  })
  assert.equal(duplicateSubmit.status, 409)

  const secondPlayerResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'arena-player-two@example.test',
      displayName: 'Arena Player Two',
      phoneNumber: '+20105550105',
      password: 'a-strong-arena-password-two',
    }),
  })
  assert.equal(secondPlayerResponse.status, 201)
  const secondPlayerCookie = secondPlayerResponse.headers.get('set-cookie')!.split(';', 1)[0]

  const firstQueueResponse = await fetch(`${baseUrl}/api/matches/queue`, {
    method: 'POST',
    headers: { Cookie: playerCookie },
  })
  assert.equal(firstQueueResponse.status, 201)
  const firstQueue = await firstQueueResponse.json() as { status: string }
  assert.equal(firstQueue.status, 'waiting')

  const secondQueueResponse = await fetch(`${baseUrl}/api/matches/queue`, {
    method: 'POST',
    headers: { Cookie: secondPlayerCookie },
  })
  assert.equal(secondQueueResponse.status, 201)
  const secondQueue = await secondQueueResponse.json() as { status: string; matchId: string }
  assert.equal(secondQueue.status, 'matched')

  const duelStateResponse = await fetch(`${baseUrl}/api/matches/${secondQueue.matchId}`, {
    headers: { Cookie: playerCookie },
  })
  assert.equal(duelStateResponse.status, 200)
  const duelState = await duelStateResponse.json() as {
    question: { id: string }
    questionCount: number
    status: string
  }
  assert.equal(duelState.status, 'ACTIVE')
  assert.equal(duelState.questionCount, 1)

  const firstDuelAnswer = await fetch(`${baseUrl}/api/matches/${secondQueue.matchId}/answer`, {
    method: 'POST',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ questionId: duelState.question.id, selectedIndex: 0 }),
  })
  assert.equal(firstDuelAnswer.status, 201)
  const firstDuelResult = await firstDuelAnswer.json() as {
    correct: boolean
    waitingForOpponent: boolean
    scoreAffectsRanking: boolean
  }
  assert.equal(firstDuelResult.correct, true)
  assert.equal(firstDuelResult.waitingForOpponent, true)
  assert.equal(firstDuelResult.scoreAffectsRanking, true)

  const secondDuelAnswer = await fetch(`${baseUrl}/api/matches/${secondQueue.matchId}/answer`, {
    method: 'POST',
    headers: { Cookie: secondPlayerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ questionId: duelState.question.id, selectedIndex: 1 }),
  })
  assert.equal(secondDuelAnswer.status, 201)
  const secondDuelResult = await secondDuelAnswer.json() as { correct: boolean; completed: boolean }
  assert.equal(secondDuelResult.correct, false)
  assert.equal(secondDuelResult.completed, true)

  const finalDuelResponse = await fetch(`${baseUrl}/api/matches/${secondQueue.matchId}`, {
    headers: { Cookie: playerCookie },
  })
  const finalDuel = await finalDuelResponse.json() as {
    status: string
    winnerId: string
    myScore: number
    opponentScore: number
  }
  assert.equal(finalDuel.status, 'COMPLETED')
  assert.equal(finalDuel.winnerId, playerId)
  assert.equal(finalDuel.myScore, 1)
  assert.equal(finalDuel.opponentScore, 0)

  const leaderboardResponse = await fetch(`${baseUrl}/api/leaderboard`)
  const leaderboard = await leaderboardResponse.json() as {
    players: Array<{ displayName: string; points: number; wins: number }>
  }
  assert.equal(leaderboard.players[0].displayName, 'Arena Player')
  assert.equal(leaderboard.players[0].points, 4)
  assert.equal(leaderboard.players[0].wins, 1)

  const protectedDelete = await fetch(`${baseUrl}/api/admin/questions/${createdBody.question.id}`, {
    method: 'DELETE',
    headers: { Cookie: founderCookie },
  })
  assert.equal(protectedDelete.status, 409)

  const adminList = await fetch(`${baseUrl}/api/admin/questions`, {
    headers: { Cookie: founderCookie },
  })
  const adminBody = await adminList.json() as { questions: Array<{ id: string; correctIndex: number }> }
  assert.equal(adminBody.questions.length, 1)
  assert.equal(adminBody.questions[0].id, createdBody.question.id)
})
