import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Post,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { AuthService } from '../auth/auth.service.js'
import { roleHasPermission } from '../auth/roles.js'
import { getSessionToken } from '../auth/session-cookie.js'
import { DatabaseService } from '../database/database.service.js'
import { CreateQuestionDto, SubmitAnswerDto } from './arena.dto.js'

interface QuestionRow {
  id: string
  exam_id?: string | null
  prompt: string
  subject: string
  difficulty: 'easy' | 'medium' | 'hard'
  choices_json: string
  correct_index: number
  created_at: string
}

interface QuizRunRow {
  id: string
  user_id: string
  question_ids_json: string
  current_index: number
  score: number
  status: 'ACTIVE' | 'COMPLETED'
}

interface DuelMatchRow {
  id: string
  player_one_id: string
  player_two_id: string
  question_ids_json: string
  current_index: number
  status: 'ACTIVE' | 'COMPLETED'
  winner_id: string | null
  points_awarded: number
}

function mapQuestionRows(rows: Array<Record<string, unknown>>): QuestionRow[] {
  return rows.map((row) => {
    if (row.difficulty !== 'easy' && row.difficulty !== 'medium' && row.difficulty !== 'hard') {
      throw new Error('Question database row has an invalid difficulty.')
    }
    return {
      id: String(row.id),
      exam_id: row.exam_id === null || row.exam_id === undefined ? null : String(row.exam_id),
      prompt: String(row.prompt),
      subject: String(row.subject),
      difficulty: row.difficulty,
      choices_json: String(row.choices_json),
      correct_index: Number(row.correct_index),
      created_at: String(row.created_at),
    }
  })
}

function publicQuestion(row: QuestionRow) {
  return {
    id: row.id,
    prompt: row.prompt,
    subject: row.subject,
    difficulty: row.difficulty,
    choices: JSON.parse(row.choices_json) as string[],
  }
}

function adminQuestion(row: QuestionRow) {
  return {
    ...publicQuestion(row),
    examId: row.exam_id ?? null,
    correctIndex: row.correct_index,
    createdAt: row.created_at,
  }
}

@Controller()
export class ArenaController {
  constructor(
    @Inject(AuthService)
    private readonly authService: AuthService,
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
  ) {}

  @Get('api/admin/questions')
  async listQuestions(@Headers('cookie') cookieHeader?: string) {
    await this.requireAdmin(cookieHeader)
    const rows = mapQuestionRows(await this.database.db.prepare(`
      SELECT id, exam_id, prompt, subject, difficulty, choices_json, correct_index, created_at
      FROM questions ORDER BY created_at DESC
    `).all())
    return { questions: rows.map(adminQuestion) }
  }

  @Post('api/admin/questions')
  async createQuestion(
    @Headers('cookie') cookieHeader: string | undefined,
    @Body(new ValidationPipe({
      expectedType: CreateQuestionDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: CreateQuestionDto,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const choices = body.choices.map((choice) => choice.trim())
    if (choices.some((choice) => choice.length === 0 || choice.length > 240)) {
      throw new BadRequestException('يجب أن يكون لكل اختيار نص صالح لا يتجاوز 240 حرفًا.')
    }
    if (body.correctIndex >= choices.length) {
      throw new BadRequestException('الإجابة الصحيحة يجب أن تطابق أحد الاختيارات.')
    }
    if (body.examId) {
      const exam = await this.database.db.prepare('SELECT id FROM exams WHERE id = ?').get(body.examId)
      if (!exam) throw new NotFoundException('الامتحان المحدد غير موجود.')
    }

    const id = randomUUID()
    const createdAt = new Date().toISOString()
    await this.database.db.prepare(`
      INSERT INTO questions (id, exam_id, prompt, subject, difficulty, choices_json, correct_index, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, body.examId ?? null, body.prompt.trim(), body.subject.trim(), body.difficulty, JSON.stringify(choices), body.correctIndex, createdAt)
    await this.database.db.prepare(`
      INSERT INTO admin_audit (id, actor_id, action, reason, created_at)
      VALUES (?, ?, 'QUESTION_CREATED', ?, ?)
    `).run(randomUUID(), actor.id, `Added a ${body.subject.trim()} question`, createdAt)
    const row = await this.getQuestion(id)
    return { question: adminQuestion(row) }
  }

  @Delete('api/admin/questions/:id')
  async deleteQuestion(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('id') id: string,
  ) {
    const actor = await this.requireAdmin(cookieHeader)
    const recordedAnswers = await this.database.db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM quiz_answers WHERE question_id = ?)
        + (SELECT COUNT(*) FROM duel_answers WHERE question_id = ?) AS count
    `).get(id, id) as { count: number }
    const activeQuizUses = (await this.database.db.prepare(`
      SELECT question_ids_json FROM quiz_runs WHERE status = 'ACTIVE'
    `).all()).some((row) => (JSON.parse(String(row.question_ids_json)) as string[]).includes(id))
    const activeDuelUses = (await this.database.db.prepare(`
      SELECT question_ids_json FROM duel_matches WHERE status = 'ACTIVE'
    `).all()).some((row) => (JSON.parse(String(row.question_ids_json)) as string[]).includes(id))
    if (recordedAnswers.count > 0 || activeQuizUses || activeDuelUses) {
      throw new ConflictException('لا يمكن حذف سؤال له نتائج محفوظة أو مستخدم في محاولة جارية.')
    }
    const result = await this.database.db.prepare('DELETE FROM questions WHERE id = ?').run(id)
    if (result.changes === 0) throw new NotFoundException('السؤال غير موجود.')
    await this.database.db.prepare(`
      INSERT INTO admin_audit (id, actor_id, action, reason, created_at)
      VALUES (?, ?, 'QUESTION_DELETED', ?, ?)
    `).run(randomUUID(), actor.id, `Deleted question ${id}`, new Date().toISOString())
    return { success: true }
  }

  @Post('api/quiz/start')
  async startPractice(@Headers('cookie') cookieHeader?: string) {
    const user = await this.requireUser(cookieHeader)
    const questions = mapQuestionRows(await this.database.db.prepare(`
      SELECT id, prompt, subject, difficulty, choices_json, correct_index, created_at
      FROM questions ORDER BY random() LIMIT 5
    `).all())
    if (questions.length === 0) {
      throw new ConflictException('لا توجد أسئلة في البنك بعد. يضيف المؤسس الأسئلة من لوحة الإدارة.')
    }

    const runId = randomUUID()
    const createdAt = new Date().toISOString()
    const questionIds = questions.map((question) => question.id)
    await this.database.db.prepare(`
      INSERT INTO quiz_runs (id, user_id, question_ids_json, current_index, score, status, created_at)
      VALUES (?, ?, ?, 0, 0, 'ACTIVE', ?)
    `).run(runId, user.id, JSON.stringify(questionIds), createdAt)

    return {
      runId,
      mode: 'practice' as const,
      scoreAffectsRanking: false,
      questionCount: questions.length,
      question: publicQuestion(questions[0]),
    }
  }

  @Post('api/quiz/:runId/answer')
  async submitAnswer(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('runId') runId: string,
    @Body(new ValidationPipe({
      expectedType: SubmitAnswerDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: SubmitAnswerDto,
  ) {
    const user = await this.requireUser(cookieHeader)
    const run = await this.database.db.prepare(`
      SELECT id, user_id, question_ids_json, current_index, score, status
      FROM quiz_runs WHERE id = ?
    `).get(runId) as QuizRunRow | undefined
    if (!run || run.user_id !== user.id) throw new NotFoundException('المحاولة غير موجودة.')
    if (run.status !== 'ACTIVE') throw new ConflictException('انتهت هذه المحاولة بالفعل.')

    const questionIds = JSON.parse(run.question_ids_json) as string[]
    const expectedQuestionId = questionIds[run.current_index]
    if (body.questionId !== expectedQuestionId) {
      throw new ConflictException('أجب عن السؤال الحالي فقط.')
    }

    const question = await this.getQuestion(expectedQuestionId)
    if (body.selectedIndex >= JSON.parse(question.choices_json).length) {
      throw new BadRequestException('الاختيار غير صالح لهذا السؤال.')
    }

    const correct = body.selectedIndex === question.correct_index
    const nextIndex = run.current_index + 1
    const nextScore = run.score + (correct ? 1 : 0)
    const completed = nextIndex >= questionIds.length
    const answeredAt = new Date().toISOString()

    await this.database.db.transaction(async () => {
      const current = await this.database.db.prepare(`
        SELECT current_index, status FROM quiz_runs WHERE id = ? AND user_id = ?
      `).get(runId, user.id) as { current_index: number; status: string } | undefined
      if (!current || current.status !== 'ACTIVE' || current.current_index !== run.current_index) {
        throw new ConflictException('تم إرسال إجابة أخرى لهذه المحاولة بالفعل.')
      }
      await this.database.db.prepare(`
        INSERT INTO quiz_answers (run_id, question_id, selected_index, is_correct, answered_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(runId, question.id, body.selectedIndex, correct ? 1 : 0, answeredAt)
      await this.database.db.prepare(`
        UPDATE quiz_runs SET current_index = ?, score = ?, status = ? WHERE id = ?
      `).run(nextIndex, nextScore, completed ? 'COMPLETED' : 'ACTIVE', runId)
    })

    const nextQuestion = completed ? null : await this.getQuestion(questionIds[nextIndex])
    return {
      correct,
      completed,
      score: nextScore,
      questionCount: questionIds.length,
      nextQuestion: nextQuestion ? publicQuestion(nextQuestion) : null,
      scoreAffectsRanking: false,
    }
  }

  @Post('api/matches/queue')
  async joinDuelQueue(@Headers('cookie') cookieHeader?: string) {
    const user = await this.requireUser(cookieHeader)
    const questions = mapQuestionRows(await this.database.db.prepare(`
      SELECT id, prompt, subject, difficulty, choices_json, correct_index, created_at
      FROM questions ORDER BY random() LIMIT 5
    `).all())
    if (questions.length === 0) {
      throw new ConflictException('لا توجد أسئلة في البنك بعد. يضيف المؤسس الأسئلة من لوحة الإدارة.')
    }

    return this.database.db.transaction(async () => {
      const activeMatch = await this.findActiveMatch(user.id)
      if (activeMatch) {
        return { status: 'matched' as const, matchId: activeMatch.id }
      }

      const alreadyQueued = await this.database.db.prepare(
        'SELECT player_id FROM duel_queue WHERE player_id = ?',
      ).get(user.id)
      if (alreadyQueued) {
        return { status: 'waiting' as const }
      }

      const opponent = await this.database.db.prepare(`
        SELECT player_id FROM duel_queue
        WHERE player_id != ?
        ORDER BY queued_at
        LIMIT 1
      `).get(user.id) as { player_id: string } | undefined

      if (!opponent) {
        await this.database.db.prepare(`
          INSERT INTO duel_queue (player_id, queued_at) VALUES (?, ?)
        `).run(user.id, new Date().toISOString())
        return { status: 'waiting' as const }
      }

      const matchId = randomUUID()
      const questionIds = questions.map((question) => question.id)
      await this.database.db.prepare(`
        INSERT INTO duel_matches (
          id, player_one_id, player_two_id, question_ids_json, current_index, status, created_at
        ) VALUES (?, ?, ?, ?, 0, 'ACTIVE', ?)
      `).run(matchId, opponent.player_id, user.id, JSON.stringify(questionIds), new Date().toISOString())
      await this.database.db.prepare('DELETE FROM duel_queue WHERE player_id IN (?, ?)')
        .run(opponent.player_id, user.id)
      return { status: 'matched' as const, matchId }
    })
  }

  @Get('api/matches/queue')
  async getDuelQueueStatus(@Headers('cookie') cookieHeader?: string) {
    const user = await this.requireUser(cookieHeader)
    const activeMatch = await this.findActiveMatch(user.id)
    if (activeMatch) return { status: 'matched' as const, matchId: activeMatch.id }
    const queued = await this.database.db.prepare(
      'SELECT player_id FROM duel_queue WHERE player_id = ?',
    ).get(user.id)
    return { status: queued ? 'waiting' as const : 'idle' as const }
  }

  @Delete('api/matches/queue')
  async leaveDuelQueue(@Headers('cookie') cookieHeader?: string) {
    const user = await this.requireUser(cookieHeader)
    await this.database.db.prepare('DELETE FROM duel_queue WHERE player_id = ?').run(user.id)
    return { success: true }
  }

  @Get('api/matches/:matchId')
  async getDuelState(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('matchId') matchId: string,
  ) {
    const user = await this.requireUser(cookieHeader)
    const match = await this.getMatch(matchId)
    if (match.player_one_id !== user.id && match.player_two_id !== user.id) {
      throw new NotFoundException('المواجهة غير موجودة.')
    }
    return this.buildDuelState(match, user.id)
  }

  @Post('api/matches/:matchId/answer')
  async submitDuelAnswer(
    @Headers('cookie') cookieHeader: string | undefined,
    @Param('matchId') matchId: string,
    @Body(new ValidationPipe({
      expectedType: SubmitAnswerDto,
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })) body: SubmitAnswerDto,
  ) {
    const user = await this.requireUser(cookieHeader)
    return this.database.db.transaction(async () => {
      const match = await this.getMatch(matchId)
      if (match.player_one_id !== user.id && match.player_two_id !== user.id) {
        throw new NotFoundException('المواجهة غير موجودة.')
      }
      if (match.status !== 'ACTIVE') throw new ConflictException('انتهت هذه المواجهة بالفعل.')
      const questionIds = JSON.parse(match.question_ids_json) as string[]
      const questionId = questionIds[match.current_index]
      if (body.questionId !== questionId) throw new ConflictException('أجب عن السؤال الحالي فقط.')

      const question = await this.getQuestion(questionId)
      const choices = JSON.parse(question.choices_json) as string[]
      if (body.selectedIndex >= choices.length) throw new BadRequestException('الاختيار غير صالح لهذا السؤال.')
      const previousAnswer = await this.database.db.prepare(`
        SELECT player_id FROM duel_answers
        WHERE match_id = ? AND player_id = ? AND question_id = ?
      `).get(matchId, user.id, questionId)
      if (previousAnswer) throw new ConflictException('تم تسجيل إجابتك لهذا السؤال بالفعل.')

      const correct = body.selectedIndex === question.correct_index
      await this.database.db.prepare(`
        INSERT INTO duel_answers (match_id, player_id, question_id, selected_index, is_correct, answered_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(matchId, user.id, questionId, body.selectedIndex, correct ? 1 : 0, new Date().toISOString())

      const answerCount = await this.database.db.prepare(`
        SELECT COUNT(*) AS count FROM duel_answers WHERE match_id = ? AND question_id = ?
      `).get(matchId, questionId) as { count: number }
      const currentAnswerCount = Number(answerCount.count)
      let completed = false
      let waitingForOpponent = currentAnswerCount < 2
      if (currentAnswerCount === 2) {
        const nextIndex = match.current_index + 1
        if (nextIndex === questionIds.length) {
          await this.finishDuel(match)
          completed = true
          waitingForOpponent = false
        } else {
          await this.database.db.prepare('UPDATE duel_matches SET current_index = ? WHERE id = ?')
            .run(nextIndex, matchId)
        }
      }
      return { correct, completed, waitingForOpponent, scoreAffectsRanking: true }
    })
  }

  @Get('api/leaderboard')
  async getLeaderboard() {
    const rows = await this.database.db.prepare(`
      SELECT id, display_name, points, wins, losses
      FROM users
      WHERE role = 'PLAYER' AND is_admin = FALSE AND points > 0
      ORDER BY points DESC, wins DESC, created_at ASC
      LIMIT 50
    `).all() as Array<{ id: string; display_name: string; points: number; wins: number; losses: number }>
    return {
      available: true,
      players: rows.map((row, index) => ({
        rank: index + 1,
        id: row.id,
        displayName: row.display_name,
        points: row.points,
        wins: row.wins,
        losses: row.losses,
      })),
    }
  }

  private async findActiveMatch(userId: string) {
    return await this.database.db.prepare(`
      SELECT id, player_one_id, player_two_id, question_ids_json, current_index, status, winner_id, points_awarded
      FROM duel_matches
      WHERE status = 'ACTIVE' AND (player_one_id = ? OR player_two_id = ?)
      ORDER BY created_at DESC LIMIT 1
    `).get(userId, userId) as DuelMatchRow | undefined
  }

  private async getMatch(matchId: string) {
    const match = await this.database.db.prepare(`
      SELECT id, player_one_id, player_two_id, question_ids_json, current_index, status, winner_id, points_awarded
      FROM duel_matches WHERE id = ?
    `).get(matchId) as DuelMatchRow | undefined
    if (!match) throw new NotFoundException('المواجهة غير موجودة.')
    return match
  }

  private async buildDuelState(match: DuelMatchRow, userId: string) {
    const questionIds = JSON.parse(match.question_ids_json) as string[]
    const currentQuestionId = questionIds[match.current_index]
    const question = currentQuestionId ? await this.getQuestion(currentQuestionId) : null
    const opponentId = match.player_one_id === userId ? match.player_two_id : match.player_one_id
    const names = await this.database.db.prepare(`
      SELECT id, display_name FROM users WHERE id IN (?, ?)
    `).all(match.player_one_id, match.player_two_id) as Array<{ id: string; display_name: string }>
    const scores = await this.database.db.prepare(`
      SELECT player_id, SUM(is_correct) AS score
      FROM duel_answers WHERE match_id = ? GROUP BY player_id
    `).all(match.id) as Array<{ player_id: string; score: number }>
    const answerState = currentQuestionId
      ? await this.database.db.prepare(`
          SELECT player_id FROM duel_answers WHERE match_id = ? AND question_id = ?
        `).all(match.id, currentQuestionId) as Array<{ player_id: string }>
      : []
    const myScore = Number(scores.find((score) => score.player_id === userId)?.score ?? 0)
    const opponentScore = Number(scores.find((score) => score.player_id === opponentId)?.score ?? 0)
    return {
      matchId: match.id,
      status: match.status,
      currentIndex: match.current_index,
      questionCount: questionIds.length,
      question: question ? publicQuestion(question) : null,
      hasAnswered: answerState.some((answer) => answer.player_id === userId),
      opponentAnswered: answerState.some((answer) => answer.player_id === opponentId),
      myScore,
      opponentScore,
      opponentName: names.find((name) => name.id === opponentId)?.display_name ?? '',
      winnerId: match.winner_id,
      winnerName: match.winner_id
        ? names.find((name) => name.id === match.winner_id)?.display_name ?? ''
        : null,
      pointsAffectRanking: true,
    }
  }

  private async finishDuel(match: DuelMatchRow) {
    if (match.points_awarded) throw new ConflictException('تم اعتماد نتيجة هذه المواجهة بالفعل.')
    const scores = await this.database.db.prepare(`
      SELECT player_id, SUM(is_correct) AS score
      FROM duel_answers WHERE match_id = ? GROUP BY player_id
    `).all(match.id) as Array<{ player_id: string; score: number }>
    const playerOneScore = Number(scores.find((score) => score.player_id === match.player_one_id)?.score ?? 0)
    const playerTwoScore = Number(scores.find((score) => score.player_id === match.player_two_id)?.score ?? 0)
    const winnerId = playerOneScore === playerTwoScore
      ? null
      : playerOneScore > playerTwoScore ? match.player_one_id : match.player_two_id

    await this.database.db.prepare(`
      UPDATE users
      SET points = points + ?, wins = wins + ?, losses = losses + ?
      WHERE id = ?
    `).run(playerOneScore + (winnerId === match.player_one_id ? 3 : 0), winnerId === match.player_one_id ? 1 : 0, winnerId && winnerId !== match.player_one_id ? 1 : 0, match.player_one_id)
    await this.database.db.prepare(`
      UPDATE users
      SET points = points + ?, wins = wins + ?, losses = losses + ?
      WHERE id = ?
    `).run(playerTwoScore + (winnerId === match.player_two_id ? 3 : 0), winnerId === match.player_two_id ? 1 : 0, winnerId && winnerId !== match.player_two_id ? 1 : 0, match.player_two_id)
    await this.database.db.prepare(`
      UPDATE duel_matches
      SET status = 'COMPLETED', current_index = ?, winner_id = ?, points_awarded = 1, finished_at = ?
      WHERE id = ? AND status = 'ACTIVE' AND points_awarded = 0
    `).run(JSON.parse(match.question_ids_json).length, winnerId, new Date().toISOString(), match.id)
  }

  private async requireAdmin(cookieHeader: string | undefined) {
    const user = await this.requireUser(cookieHeader)
    if (!roleHasPermission(user.role, 'manage_questions')) {
      throw new ForbiddenException('رتبتك لا تسمح بإدارة بنك الأسئلة.')
    }
    return user
  }

  private async requireUser(cookieHeader: string | undefined) {
    const user = await this.authService.getUserForSession(getSessionToken(cookieHeader))
    if (!user) throw new UnauthorizedException('سجّل الدخول أولًا.')
    return user
  }

  private async getQuestion(id: string) {
    const question = await this.database.db.prepare(`
      SELECT id, exam_id, prompt, subject, difficulty, choices_json, correct_index, created_at
      FROM questions WHERE id = ?
    `).get(id) as QuestionRow | undefined
    if (!question) throw new NotFoundException('السؤال غير موجود.')
    return question
  }
}
