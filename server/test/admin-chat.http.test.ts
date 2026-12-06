import 'reflect-metadata'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'agri-battle-admin-chat-'))
process.env.AGRI_BATTLE_DB = join(temporaryDirectory, 'admin-chat.sqlite')
delete process.env.DATABASE_URL
process.env.FOUNDER_SETUP_SECRET = 'test-only-admin-chat-secret'
delete process.env.CHATBOT_API_KEY
delete process.env.CHATBOT_API_URL
delete process.env.CHATBOT_MODEL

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

after(async () => {
  await app.close()
  rmSync(temporaryDirectory, { recursive: true, force: true })
})

test('founders can appoint founder assistants, moderate chat, restore disabled users, and erase personal data', async () => {
  const primaryResponse = await fetch(`${baseUrl}/api/auth/founder/bootstrap`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-founder-setup-secret': 'test-only-admin-chat-secret',
    },
    body: JSON.stringify({
      email: 'primary-founder@example.test',
      password: 'a-strong-primary-founder-password',
    }),
  })
  assert.equal(primaryResponse.status, 201)
  const primaryBody = await primaryResponse.json() as { user: { id: string; role: string } }
  const primaryId = primaryBody.user.id
  const primaryCookie = primaryResponse.headers.get('set-cookie')!.split(';', 1)[0]
  assert.equal(primaryBody.user.role, 'FOUNDER')
  const primaryProfileResponse = await fetch(`${baseUrl}/api/profile/me`, {
    headers: { Cookie: primaryCookie },
  })
  const primaryProfile = await primaryProfileResponse.json() as { profile: { isPrimaryFounder: boolean } }
  assert.equal(primaryProfile.profile.isPrimaryFounder, true)

  const playerResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'cofounder@example.test',
      displayName: 'Future Founder',
      phoneNumber: '+20105550106',
      password: 'a-strong-cofounder-password',
    }),
  })
  assert.equal(playerResponse.status, 201)
  const playerBody = await playerResponse.json() as { user: { id: string } }
  const playerId = playerBody.user.id
  let playerCookie = playerResponse.headers.get('set-cookie')!.split(';', 1)[0]

  const memberResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'member@example.test',
      displayName: 'Abusive Member',
      phoneNumber: '+20105550107',
      password: 'a-strong-member-password',
    }),
  })
  assert.equal(memberResponse.status, 201)
  const memberBody = await memberResponse.json() as { user: { id: string } }
  const memberId = memberBody.user.id
  const memberCookie = memberResponse.headers.get('set-cookie')!.split(';', 1)[0]

  const targetUpdate = await fetch(`${baseUrl}/api/admin/users/${memberId}`, {
    method: 'PATCH',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetPoints: 250 }),
  })
  assert.equal(targetUpdate.status, 200)
  const noteResponse = await fetch(`${baseUrl}/api/admin/users/${memberId}/notes`, {
    method: 'POST',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ note: 'Follow up on the study plan.' }),
  })
  assert.equal(noteResponse.status, 201)
  const noteBody = await noteResponse.json() as { note: { note: string; authorName: string } }
  assert.equal(noteBody.note.note, 'Follow up on the study plan.')
  assert.equal(noteBody.note.authorName, 'الحداد')

  const examResponse = await fetch(`${baseUrl}/api/admin/exams`, {
    method: 'POST',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Plant Biology Midterm',
      subject: 'Plant Biology',
      description: 'Midterm review',
      timeLimitSeconds: 1800,
    }),
  })
  assert.equal(examResponse.status, 201)
  const examBody = await examResponse.json() as { exam: { id: string; status: string } }
  assert.equal(examBody.exam.status, 'DRAFT')
  const examQuestionResponse = await fetch(`${baseUrl}/api/admin/questions`, {
    method: 'POST',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      examId: examBody.exam.id,
      prompt: 'Which pigment captures light?',
      subject: 'Plant Biology',
      difficulty: 'easy',
      choices: ['Chlorophyll', 'Cellulose', 'Starch', 'Lignin'],
      correctIndex: 0,
    }),
  })
  assert.equal(examQuestionResponse.status, 201)
  const publishExamResponse = await fetch(`${baseUrl}/api/admin/exams/${examBody.exam.id}/status`, {
    method: 'PATCH',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'PUBLISHED' }),
  })
  assert.equal(publishExamResponse.status, 200)
  const examsListResponse = await fetch(`${baseUrl}/api/admin/exams`, {
    headers: { Cookie: primaryCookie },
  })
  const examsList = await examsListResponse.json() as { exams: Array<{ id: string; questionCount: number; status: string }> }
  assert.equal(examsList.exams[0].id, examBody.exam.id)
  assert.equal(examsList.exams[0].questionCount, 1)
  assert.equal(examsList.exams[0].status, 'PUBLISHED')

  const materialResponse = await fetch(`${baseUrl}/api/admin/materials`, {
    method: 'POST',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Plant Biology Textbook',
      subject: 'Plant Biology',
      contentType: 'book',
      description: 'Course reading',
    }),
  })
  assert.equal(materialResponse.status, 201)
  const materialBody = await materialResponse.json() as { material: { id: string; published: boolean } }
  const upload = new FormData()
  upload.append('file', new Blob(['%PDF-1.4 test content'], { type: 'application/pdf' }), 'plant-biology.pdf')
  const materialUploadResponse = await fetch(`${baseUrl}/api/admin/materials/${materialBody.material.id}/file`, {
    method: 'POST',
    headers: { Cookie: primaryCookie },
    body: upload,
  })
  assert.equal(materialUploadResponse.status, 201)
  const uploadedBody = await materialUploadResponse.json() as { material: { fileUrl: string | null } }
  assert.ok(uploadedBody.material.fileUrl)
  const publishMaterialResponse = await fetch(`${baseUrl}/api/admin/materials/${materialBody.material.id}/publish`, {
    method: 'PATCH',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ published: true }),
  })
  assert.equal(publishMaterialResponse.status, 200)
  const publicMaterialsResponse = await fetch(`${baseUrl}/api/materials`)
  const publicMaterials = await publicMaterialsResponse.json() as { materials: Array<{ id: string; fileUrl: string | null }> }
  const publicMaterial = publicMaterials.materials.find((material) => material.id === materialBody.material.id)
  if (!publicMaterial?.fileUrl) throw new Error('Published material file was not returned.')
  const publicFileResponse = await fetch(`${baseUrl}${publicMaterial.fileUrl}`)
  assert.equal(publicFileResponse.status, 200)
  assert.match(publicFileResponse.headers.get('content-type') ?? '', /application\/pdf/)
  assert.match(await publicFileResponse.text(), /PDF-1\.4/)

  const tutorResponse = await fetch(`${baseUrl}/api/chatbot/message`, {
    method: 'POST',
    headers: { Cookie: memberCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Explain photosynthesis.' }] }),
  })
  assert.equal(tutorResponse.status, 201)
  const tutorBody = await tutorResponse.json() as { content: string; mode: string }
  assert.equal(tutorBody.mode, 'local')
  assert.match(tutorBody.content, /photosynthesis|البناء الضوئي/i)
  const aiMonitorResponse = await fetch(`${baseUrl}/api/admin/ai-interactions`, {
    headers: { Cookie: primaryCookie },
  })
  const aiMonitorBody = await aiMonitorResponse.json() as {
    interactions: Array<{ question: string; userName: string; response: string }>
  }
  assert.equal(aiMonitorBody.interactions[0].question, 'Explain photosynthesis.')
  assert.equal(aiMonitorBody.interactions[0].userName, 'Abusive Member')
  assert.match(aiMonitorBody.interactions[0].response, /photosynthesis|البناء الضوئي/i)

  process.env.CHATBOT_MODEL = 'test-model'
  try {
    const incompleteProviderResponse = await fetch(`${baseUrl}/api/chatbot/message`, {
      method: 'POST',
      headers: { Cookie: memberCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assistantType: 'tutor',
        messages: [{ role: 'user', content: 'Explain photosynthesis.' }],
      }),
    })
    assert.equal(incompleteProviderResponse.status, 503)
  } finally {
    delete process.env.CHATBOT_MODEL
  }

  const originalFetch = globalThis.fetch
  const prompts: string[] = []
  const providerLimits: number[] = []
  const providerMessageCounts: number[] = []
  process.env.CHATBOT_API_URL = 'https://provider.example/v1/chat/completions'
  process.env.CHATBOT_API_KEY = 'test-provider-key'
  process.env.CHATBOT_MODEL = 'test-model'
  globalThis.fetch = async (input, init) => {
    if (String(input) !== process.env.CHATBOT_API_URL) return originalFetch(input, init)
    const request = JSON.parse(String(init?.body)) as {
      messages: Array<{ role: string; content: string }>
      max_tokens: number
    }
    prompts.push(request.messages[0].content)
    providerLimits.push(request.max_tokens)
    providerMessageCounts.push(request.messages.length)
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'Provider response' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    for (const assistantType of ['support', 'tutor'] as const) {
      const aiResponse = await fetch(`${baseUrl}/api/chatbot/message`, {
        method: 'POST',
        headers: { Cookie: memberCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assistantType,
          messages: Array.from({ length: 10 }, (_, index) => ({
            role: index % 2 === 0 ? 'assistant' : 'user',
            content: `Message ${index}`,
          })),
        }),
      })
      assert.equal(aiResponse.status, 201)
      const aiBody = await aiResponse.json() as { content: string; mode: string }
      assert.equal(aiBody.mode, 'ai')
      assert.equal(aiBody.content, 'Provider response')
    }
  } finally {
    globalThis.fetch = originalFetch
    delete process.env.CHATBOT_API_URL
    delete process.env.CHATBOT_API_KEY
    delete process.env.CHATBOT_MODEL
  }
  assert.equal(prompts.length, 2)
  assert.deepEqual(providerLimits, [240, 480])
  assert.deepEqual(providerMessageCounts, [7, 9])
  assert.match(prompts[0], /مساعد منصة AGRI BATTLE/)
  assert.match(prompts[1], /المعلّم الزراعي/)
  assert.notEqual(prompts[0], prompts[1])

  const defaultProviderFetch = globalThis.fetch
  let defaultProviderRequest: { endpoint: string; model: string; hasTemperature: boolean } | null = null
  process.env.CHATBOT_API_KEY = 'test-provider-key'
  delete process.env.CHATBOT_API_URL
  delete process.env.CHATBOT_MODEL
  globalThis.fetch = async (input, init) => {
    if (String(input) === `${baseUrl}/api/chatbot/message`) return defaultProviderFetch(input, init)
    const request = JSON.parse(String(init?.body)) as { model: string }
    defaultProviderRequest = {
      endpoint: String(input),
      model: request.model,
      hasTemperature: Object.prototype.hasOwnProperty.call(request, 'temperature'),
    }
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'Gemini response' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const defaultProviderResponse = await fetch(`${baseUrl}/api/chatbot/message`, {
      method: 'POST',
      headers: { Cookie: memberCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assistantType: 'tutor',
        messages: [{ role: 'user', content: 'Explain photosynthesis.' }],
      }),
    })
    assert.equal(defaultProviderResponse.status, 201)
    assert.deepEqual(defaultProviderRequest, {
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      model: 'gemini-3.6-flash',
      hasTemperature: false,
    })
  } finally {
    globalThis.fetch = defaultProviderFetch
    delete process.env.CHATBOT_API_KEY
    delete process.env.CHATBOT_API_URL
    delete process.env.CHATBOT_MODEL
  }

  const providerErrorFetch = globalThis.fetch
  const providerEndpoint = 'https://provider.example/v1/chat/completions'
  process.env.CHATBOT_API_KEY = 'test-provider-key'
  process.env.CHATBOT_API_URL = providerEndpoint
  process.env.CHATBOT_MODEL = 'test-model'
  globalThis.fetch = async (input, init) => {
    if (String(input) === `${baseUrl}/api/chatbot/message`) return providerErrorFetch(input, init)
    return new Response(JSON.stringify({ error: { message: 'Invalid request' } }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  try {
    const providerErrorResponse = await fetch(`${baseUrl}/api/chatbot/message`, {
      method: 'POST',
      headers: { Cookie: memberCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assistantType: 'tutor',
        messages: [{ role: 'user', content: 'Explain photosynthesis.' }],
      }),
    })
    assert.equal(providerErrorResponse.status, 503)
    const providerErrorBody = await providerErrorResponse.json() as { message: string }
    assert.match(providerErrorBody.message, /HTTP 400/)
  } finally {
    globalThis.fetch = providerErrorFetch
    delete process.env.CHATBOT_API_KEY
    delete process.env.CHATBOT_API_URL
    delete process.env.CHATBOT_MODEL
  }

  const deniedAdminList = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Cookie: playerCookie },
  })
  assert.equal(deniedAdminList.status, 403)

  const promoteResponse = await fetch(`${baseUrl}/api/admin/founders`, {
    method: 'PATCH',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'cofounder@example.test' }),
  })
  assert.equal(promoteResponse.status, 200)

  const promotedSession = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: playerCookie },
  })
  const promotedBody = await promotedSession.json() as { user: { role: string } | null }
  assert.equal(promotedBody.user, null)
  const promotedLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'cofounder@example.test', password: 'a-strong-cofounder-password' }),
  })
  assert.equal(promotedLogin.status, 201)
  playerCookie = promotedLogin.headers.get('set-cookie')!.split(';', 1)[0]
  const promotedLoginBody = await promotedLogin.json() as { user: { role: string } }
  assert.equal(promotedLoginBody.user.role, 'FOUNDER_ASSISTANT')
  const cofounderProfileResponse = await fetch(`${baseUrl}/api/profile/me`, {
    headers: { Cookie: playerCookie },
  })
  const cofounderProfile = await cofounderProfileResponse.json() as { profile: { isPrimaryFounder: boolean } }
  assert.equal(cofounderProfile.profile.isPrimaryFounder, false)
  const renameCofounder = await fetch(`${baseUrl}/api/profile/me`, {
    method: 'PATCH',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: 'Future Founder Renamed', bio: '', avatarKey: 'leaf' }),
  })
  assert.equal(renameCofounder.status, 200)

  const designUpdate = {
    accent: '#7252d8',
    pageBackground: null,
    surface: null,
    text: null,
    buttonBackground: null,
    buttonText: null,
    buttonRadius: null,
    positions: {
      '.site-shell[data-page="/admin/design"] > section.page-card:nth-of-type(1)': { x: 24, y: -8 },
    },
    elements: {
      '.site-shell[data-page="/admin/design"] > section.page-card:nth-of-type(1)': {
        color: '#fefefe',
        backgroundColor: null,
        borderColor: null,
        fontSize: 18,
        fontWeight: null,
        textAlign: null,
        borderRadius: 8,
        borderWidth: null,
        padding: 12,
        margin: null,
        width: null,
        opacity: 90,
      },
    },
  }
  const designAccess = await fetch(`${baseUrl}/api/admin/design`, {
    headers: { Cookie: primaryCookie },
  })
  assert.equal(designAccess.status, 200)
  const designPublish = await fetch(`${baseUrl}/api/admin/design`, {
    method: 'PATCH',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(designUpdate),
  })
  assert.equal(designPublish.status, 200)
  const publishedDesign = await fetch(`${baseUrl}/api/admin/design/published`)
  const publishedDesignBody = await publishedDesign.json() as {
    design: {
      accent: string
      positions: Record<string, { x: number; y: number }>
      elements: Record<string, { color: string | null; fontSize: number | null; padding: number | null }>
    }
  }
  assert.equal(publishedDesignBody.design.accent, '#7252d8')
  assert.equal(publishedDesignBody.design.positions['.site-shell[data-page="/admin/design"] > section.page-card:nth-of-type(1)'].x, 24)
  assert.equal(publishedDesignBody.design.elements['.site-shell[data-page="/admin/design"] > section.page-card:nth-of-type(1)'].fontSize, 18)
  assert.equal(publishedDesignBody.design.elements['.site-shell[data-page="/admin/design"] > section.page-card:nth-of-type(1)'].padding, 12)
  const cofounderDesignAccess = await fetch(`${baseUrl}/api/admin/design`, {
    headers: { Cookie: playerCookie },
  })
  assert.equal(cofounderDesignAccess.status, 200)
  const cofounderDesignPublish = await fetch(`${baseUrl}/api/admin/design`, {
    method: 'PATCH',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...designUpdate, accent: '#4b8f52' }),
  })
  assert.equal(cofounderDesignPublish.status, 200)
  const playerDesignAccess = await fetch(`${baseUrl}/api/admin/design`, {
    headers: { Cookie: memberCookie },
  })
  assert.equal(playerDesignAccess.status, 403)
  const invalidDesign = await fetch(`${baseUrl}/api/admin/design`, {
    method: 'PATCH',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...designUpdate, positions: { 'body{color:red}': { x: 0, y: 0 } } }),
  })
  assert.equal(invalidDesign.status, 400)
  const invalidElementDesign = await fetch(`${baseUrl}/api/admin/design`, {
    method: 'PATCH',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...designUpdate,
      elements: {
        '.site-shell[data-page="/admin/design"] > section.page-card:nth-of-type(1)': {
          ...designUpdate.elements['.site-shell[data-page="/admin/design"] > section.page-card:nth-of-type(1)'],
          color: 'red;position:fixed',
        },
      },
    }),
  })
  assert.equal(invalidElementDesign.status, 400)

  const cofounderCannotPromote = await fetch(`${baseUrl}/api/admin/founders`, {
    method: 'PATCH',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'member@example.test' }),
  })
  assert.equal(cofounderCannotPromote.status, 403)

  const deniedChat = await fetch(`${baseUrl}/api/chat/messages`, {
    headers: { 'Content-Type': 'application/json' },
  })
  assert.equal(deniedChat.status, 401)

  const sentResponse = await fetch(`${baseUrl}/api/chat/messages`, {
    method: 'POST',
    headers: { Cookie: memberCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Please keep the public chat respectful.' }),
  })
  assert.equal(sentResponse.status, 201)
  const sentBody = await sentResponse.json() as { message: { id: string; senderName: string } }
  assert.equal(sentBody.message.senderName, 'Abusive Member')

  const deniedEdit = await fetch(`${baseUrl}/api/chat/messages/${sentBody.message.id}`, {
    method: 'PATCH',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Someone else edited this.' }),
  })
  assert.equal(deniedEdit.status, 404)

  const ownerEdit = await fetch(`${baseUrl}/api/chat/messages/${sentBody.message.id}`, {
    method: 'PATCH',
    headers: { Cookie: memberCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Please keep the public chat respectful and kind.' }),
  })
  assert.equal(ownerEdit.status, 200)
  const ownerEditBody = await ownerEdit.json() as { success: boolean; editedAt: string }
  assert.equal(ownerEditBody.success, true)
  assert.equal(typeof ownerEditBody.editedAt, 'string')

  const moderationListResponse = await fetch(`${baseUrl}/api/admin/chat/messages`, {
    headers: { Cookie: primaryCookie },
  })
  const moderationList = await moderationListResponse.json() as {
    messages: Array<{ id: string; senderEmail: string; content: string; deleted: boolean }>
  }
  assert.equal(moderationList.messages[0].senderEmail, 'member@example.test')
  assert.equal(moderationList.messages[0].content, 'Please keep the public chat respectful and kind.')
  assert.equal(moderationList.messages[0].deleted, false)

  const chatRead = await fetch(`${baseUrl}/api/chat/messages`, {
    headers: { Cookie: primaryCookie },
  })
  const chatBody = await chatRead.json() as { messages: Array<{ id: string; content: string; deleted: boolean; editedAt: string | null }> }
  assert.equal(chatBody.messages[0].content, 'Please keep the public chat respectful and kind.')
  assert.equal(chatBody.messages[0].deleted, false)
  assert.equal(chatBody.messages[0].editedAt, ownerEditBody.editedAt)

  const addReaction = await fetch(`${baseUrl}/api/chat/messages/${sentBody.message.id}/reactions`, {
    method: 'POST',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ emoji: '👍' }),
  })
  assert.equal(addReaction.status, 201)
  const reactionRead = await fetch(`${baseUrl}/api/chat/messages`, {
    headers: { Cookie: primaryCookie },
  })
  const reactionBody = await reactionRead.json() as {
    messages: Array<{ id: string; reactions: Array<{ emoji: string; count: number; reacted: boolean }> }>
  }
  const reactedMessage = reactionBody.messages.find((message) => message.id === sentBody.message.id)
  assert.equal(reactedMessage?.reactions[0].emoji, '👍')
  assert.equal(reactedMessage?.reactions[0].count, 1)
  assert.equal(reactedMessage?.reactions[0].reacted, true)
  const removeReaction = await fetch(`${baseUrl}/api/chat/messages/${sentBody.message.id}/reactions/%F0%9F%91%8D`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie },
  })
  assert.equal(removeReaction.status, 200)

  const removeMessage = await fetch(`${baseUrl}/api/admin/chat/messages/${sentBody.message.id}`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Abusive language reported' }),
  })
  assert.equal(removeMessage.status, 200)

  const moderatedChat = await fetch(`${baseUrl}/api/chat/messages`, {
    headers: { Cookie: memberCookie },
  })
  const moderatedBody = await moderatedChat.json() as { messages: Array<{ content: string; deleted: boolean }> }
  assert.equal(moderatedBody.messages[0].content, '')
  assert.equal(moderatedBody.messages[0].deleted, true)

  const imageData = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
  const imageForm = new FormData()
  imageForm.set('content', 'Field photo')
  imageForm.set('file', new Blob([imageData], { type: 'image/png' }), 'field.png')
  const imageMessageResponse = await fetch(`${baseUrl}/api/chat/messages`, {
    method: 'POST',
    headers: { Cookie: memberCookie },
    body: imageForm,
  })
  assert.equal(imageMessageResponse.status, 201)
  const imageMessageBody = await imageMessageResponse.json() as {
    message: { id: string; attachment: { url: string; kind: string; mimeType: string } | null }
  }
  assert.equal(imageMessageBody.message.attachment?.kind, 'image')
  assert.equal(imageMessageBody.message.attachment?.mimeType, 'image/png')

  const imageMedia = await fetch(`${baseUrl}${imageMessageBody.message.attachment?.url}`, {
    headers: { Cookie: playerCookie },
  })
  assert.equal(imageMedia.status, 200)
  assert.equal(imageMedia.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await imageMedia.arrayBuffer()), imageData)
  const anonymousMedia = await fetch(`${baseUrl}${imageMessageBody.message.attachment?.url}`)
  assert.equal(anonymousMedia.status, 401)

  const removeImage = await fetch(`${baseUrl}/api/admin/chat/messages/${imageMessageBody.message.id}`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Inappropriate image' }),
  })
  assert.equal(removeImage.status, 200)
  const removedImageMedia = await fetch(`${baseUrl}${imageMessageBody.message.attachment?.url}`, {
    headers: { Cookie: memberCookie },
  })
  assert.equal(removedImageMedia.status, 404)

  const audioData = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x00])
  const audioForm = new FormData()
  audioForm.set('file', new Blob([audioData], { type: 'audio/webm;codecs=opus' }), 'voice.webm')
  const audioMessageResponse = await fetch(`${baseUrl}/api/chat/messages`, {
    method: 'POST',
    headers: { Cookie: memberCookie },
    body: audioForm,
  })
  assert.equal(audioMessageResponse.status, 201)
  const audioMessageBody = await audioMessageResponse.json() as {
    message: { id: string; attachment: { url: string; kind: string } | null }
  }
  assert.equal(audioMessageBody.message.attachment?.kind, 'audio')
  const mp4AudioData = Buffer.from([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0, 0, 0, 0])
  const mp4AudioForm = new FormData()
  mp4AudioForm.set('file', new Blob([mp4AudioData], { type: 'audio/mp4;codecs=mp4a.40.2' }), 'voice.m4a')
  const mp4AudioResponse = await fetch(`${baseUrl}/api/chat/messages`, {
    method: 'POST',
    headers: { Cookie: memberCookie },
    body: mp4AudioForm,
  })
  assert.equal(mp4AudioResponse.status, 201)
  const mp4AudioBody = await mp4AudioResponse.json() as {
    message: { attachment: { url: string; mimeType: string } | null }
  }
  assert.equal(mp4AudioBody.message.attachment?.mimeType, 'audio/mp4')
  const mp4Media = await fetch(`${baseUrl}${mp4AudioBody.message.attachment?.url}`, {
    headers: { Cookie: playerCookie },
  })
  assert.equal(mp4Media.status, 200)
  assert.equal(mp4Media.headers.get('content-type'), 'audio/mp4')
  assert.deepEqual(Buffer.from(await mp4Media.arrayBuffer()), mp4AudioData)
  const removeOwnMessage = await fetch(`${baseUrl}/api/chat/messages/${audioMessageBody.message.id}`, {
    method: 'DELETE',
    headers: { Cookie: memberCookie },
  })
  assert.equal(removeOwnMessage.status, 200)
  const removedOwnMedia = await fetch(`${baseUrl}${audioMessageBody.message.attachment?.url}`, {
    headers: { Cookie: memberCookie },
  })
  assert.equal(removedOwnMedia.status, 404)

  const protectPrimary = await fetch(`${baseUrl}/api/admin/users/${primaryId}`, {
    method: 'DELETE',
    headers: { Cookie: playerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'This must not delete the owner' }),
  })
  assert.equal(protectPrimary.status, 403)

  const removeAccount = await fetch(`${baseUrl}/api/admin/users/${memberId}`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Repeated abusive behavior' }),
  })
  assert.equal(removeAccount.status, 200)

  const revokedSession = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: memberCookie },
  })
  const revokedBody = await revokedSession.json() as { user: null }
  assert.equal(revokedBody.user, null)

  const removedLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'member@example.test',
      password: 'a-strong-member-password',
    }),
  })
  assert.equal(removedLogin.status, 401)

  const restoreAccount = await fetch(`${baseUrl}/api/admin/users/${memberId}/restore`, {
    method: 'PATCH',
    headers: { Cookie: primaryCookie },
  })
  assert.equal(restoreAccount.status, 200)
  const restoredLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'member@example.test',
      password: 'a-strong-member-password',
    }),
  })
  assert.equal(restoredLogin.status, 201)
  const restoredCookie = restoredLogin.headers.get('set-cookie')!.split(';', 1)[0]
  const removeRestoredAccount = await fetch(`${baseUrl}/api/admin/users/${memberId}`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Second moderation review' }),
  })
  assert.equal(removeRestoredAccount.status, 200)
  const restoredSessionRevoked = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: restoredCookie },
  })
  assert.equal((await restoredSessionRevoked.json() as { user: null }).user, null)

  const permanentUserResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'permanent@example.test',
      displayName: 'Permanent Deletion Test',
      phoneNumber: '+20105550108',
      password: 'a-strong-permanent-password',
    }),
  })
  assert.equal(permanentUserResponse.status, 201)
  const permanentUserBody = await permanentUserResponse.json() as { user: { id: string } }
  const permanentUserId = permanentUserBody.user.id
  const permanentUserCookie = permanentUserResponse.headers.get('set-cookie')!.split(';', 1)[0]
  const permanentUserNote = await fetch(`${baseUrl}/api/admin/users/${permanentUserId}/notes`, {
    method: 'POST',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ note: 'Private note to erase with the account.' }),
  })
  assert.equal(permanentUserNote.status, 201)
  const permanentUserChat = await fetch(`${baseUrl}/api/chat/messages`, {
    method: 'POST',
    headers: { Cookie: permanentUserCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Private message to erase with the account.' }),
  })
  assert.equal(permanentUserChat.status, 201)
  const permanentUserChatBody = await permanentUserChat.json() as { message: { id: string } }
  const permanentUserTutor = await fetch(`${baseUrl}/api/chatbot/message`, {
    method: 'POST',
    headers: { Cookie: permanentUserCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'A private tutor question to erase.' }] }),
  })
  assert.equal(permanentUserTutor.status, 201)

  const protectPrimaryPermanent = await fetch(`${baseUrl}/api/admin/users/${primaryId}/permanent`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Protect the primary founder' }),
  })
  assert.equal(protectPrimaryPermanent.status, 403)
  const permanentDelete = await fetch(`${baseUrl}/api/admin/users/${permanentUserId}/permanent`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Requested permanent removal' }),
  })
  assert.equal(permanentDelete.status, 200)
  const permanentUserSession = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: permanentUserCookie },
  })
  assert.equal((await permanentUserSession.json() as { user: null }).user, null)
  const cannotRestorePermanentUser = await fetch(`${baseUrl}/api/admin/users/${permanentUserId}/restore`, {
    method: 'PATCH',
    headers: { Cookie: primaryCookie },
  })
  assert.equal(cannotRestorePermanentUser.status, 404)

  const permanentlyDeletedChat = await fetch(`${baseUrl}/api/admin/chat/messages`, {
    headers: { Cookie: primaryCookie },
  })
  const permanentlyDeletedChatBody = await permanentlyDeletedChat.json() as {
    messages: Array<{ id: string; content: string; deleted: boolean }>
  }
  const erasedMessage = permanentlyDeletedChatBody.messages.find((message) => message.id === permanentUserChatBody.message.id)
  assert.equal(erasedMessage, undefined)

  const remainingAiInteractions = await fetch(`${baseUrl}/api/admin/ai-interactions`, {
    headers: { Cookie: primaryCookie },
  })
  const remainingAiBody = await remainingAiInteractions.json() as {
    interactions: Array<{ question: string }>
  }
  assert.equal(remainingAiBody.interactions.some((interaction) => interaction.question === 'A private tutor question to erase.'), false)

  const auditResponse = await fetch(`${baseUrl}/api/admin/audit`, {
    headers: { Cookie: primaryCookie },
  })
  const auditBody = await auditResponse.json() as { entries: Array<{ action: string }> }
  const auditActions = new Set(auditBody.entries.map((entry) => entry.action))
  for (const action of [
    'ACCOUNT_REMOVED',
    'ACCOUNT_RESTORED',
    'ACCOUNT_PERMANENTLY_DELETED',
    'ACCOUNT_NOTE_ADDED',
    'ACCOUNT_TARGET_UPDATED',
    'CHAT_MESSAGE_REMOVED',
    'EXAM_CREATED',
    'EXAM_STATUS_UPDATED',
    'FOUNDER_ASSISTANT_GRANTED',
    'MATERIAL_CREATED',
    'MATERIAL_FILE_UPLOADED',
    'MATERIAL_PUBLISHED',
    'QUESTION_CREATED',
    'SITE_DESIGN_PUBLISHED',
  ]) assert.ok(auditActions.has(action), `Missing audit action ${action}`)

  const adminList = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Cookie: primaryCookie },
  })
  const adminBody = await adminList.json() as {
    users: Array<{
      id: string
      status: string
      isOnline: boolean
      role: string
      email: string
      isPrimaryFounder: boolean
      targetPoints: number
      notes: Array<{ note: string }>
    }>
  }
  const removedUser = adminBody.users.find((account) => account.id === memberId)
  assert.equal(removedUser?.status, 'DELETED')
  assert.equal(removedUser?.role, 'PLAYER')
  assert.equal(removedUser?.isPrimaryFounder, false)
  assert.equal(removedUser?.targetPoints, 250)
  assert.equal(removedUser?.isOnline, false)
  assert.equal(removedUser?.notes[0].note, 'Follow up on the study plan.')
  const permanentlyDeletedUser = adminBody.users.find((account) => account.id === permanentUserId)
  assert.equal(permanentlyDeletedUser, undefined)
  const primaryAccount = adminBody.users.find((account) => account.id === primaryId)
  assert.equal(primaryAccount?.isPrimaryFounder, true)
  assert.equal(primaryAccount?.isOnline, true)
  assert.equal(adminBody.users.find((account) => account.id === playerId)?.role, 'FOUNDER_ASSISTANT')

  for (let index = 0; index < 30; index += 1) {
    const response = await fetch(`${baseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: `Rate-limit test ${index}` }),
    })
    assert.equal(response.status, 201)
  }
  const rateLimited = await fetch(`${baseUrl}/api/chat/messages`, {
    method: 'POST',
    headers: { Cookie: primaryCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'This is the thirty-first message.' }),
  })
  assert.equal(rateLimited.status, 429)

  const chatsBeforeReviewDelete = await fetch(`${baseUrl}/api/admin/chat/messages`, {
    headers: { Cookie: primaryCookie },
  })
  const chatsBeforeReviewDeleteBody = await chatsBeforeReviewDelete.json() as { messages: Array<{ id: string }> }
  assert.ok(chatsBeforeReviewDeleteBody.messages.some((message) => message.id === sentBody.message.id))
  const deniedReviewDelete = await fetch(`${baseUrl}/api/admin/chat/messages/${sentBody.message.id}/review`, { method: 'DELETE' })
  assert.equal(deniedReviewDelete.status, 401)
  const reviewedChatDelete = await fetch(`${baseUrl}/api/admin/chat/messages/${sentBody.message.id}/review`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie },
  })
  assert.equal(reviewedChatDelete.status, 200)
  const chatsAfterReviewDelete = await fetch(`${baseUrl}/api/admin/chat/messages`, {
    headers: { Cookie: primaryCookie },
  })
  const chatsAfterReviewDeleteBody = await chatsAfterReviewDelete.json() as { messages: Array<{ id: string }> }
  assert.equal(chatsAfterReviewDeleteBody.messages.length, chatsBeforeReviewDeleteBody.messages.length - 1)
  assert.equal(chatsAfterReviewDeleteBody.messages.some((message) => message.id === sentBody.message.id), false)

  const aiBeforeReviewDelete = await fetch(`${baseUrl}/api/admin/ai-interactions`, {
    headers: { Cookie: primaryCookie },
  })
  const aiBeforeReviewDeleteBody = await aiBeforeReviewDelete.json() as { interactions: Array<{ id: string; question: string }> }
  const photosynthesisInteraction = aiBeforeReviewDeleteBody.interactions.find((interaction) => interaction.question === 'Explain photosynthesis.')
  assert.ok(photosynthesisInteraction)
  const reviewedAiDelete = await fetch(`${baseUrl}/api/admin/ai-interactions/${photosynthesisInteraction.id}/review`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie },
  })
  assert.equal(reviewedAiDelete.status, 200)
  const aiAfterReviewDelete = await fetch(`${baseUrl}/api/admin/ai-interactions`, {
    headers: { Cookie: primaryCookie },
  })
  const aiAfterReviewDeleteBody = await aiAfterReviewDelete.json() as { interactions: Array<{ id: string }> }
  assert.equal(aiAfterReviewDeleteBody.interactions.some((interaction) => interaction.id === photosynthesisInteraction.id), false)

  const auditBeforeReviewDelete = await fetch(`${baseUrl}/api/admin/audit`, {
    headers: { Cookie: primaryCookie },
  })
  const auditBeforeReviewDeleteBody = await auditBeforeReviewDelete.json() as { entries: Array<{ id: string; action: string }> }
  const reviewedAuditEntry = auditBeforeReviewDeleteBody.entries.find((entry) => entry.action === 'SITE_DESIGN_PUBLISHED')
  assert.ok(reviewedAuditEntry)
  const reviewedAuditDelete = await fetch(`${baseUrl}/api/admin/audit/${reviewedAuditEntry.id}`, {
    method: 'DELETE',
    headers: { Cookie: primaryCookie },
  })
  assert.equal(reviewedAuditDelete.status, 200)
  const auditAfterReviewDelete = await fetch(`${baseUrl}/api/admin/audit`, {
    headers: { Cookie: primaryCookie },
  })
  const auditAfterReviewDeleteBody = await auditAfterReviewDelete.json() as { entries: Array<{ id: string }> }
  assert.equal(auditAfterReviewDeleteBody.entries.some((entry) => entry.id === reviewedAuditEntry.id), false)
})
