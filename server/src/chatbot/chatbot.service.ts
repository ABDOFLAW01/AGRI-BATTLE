import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  Inject,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { DatabaseService } from '../database/database.service.js'
import type { ChatbotMessageDto } from './chatbot.dto.js'

@Injectable()
export class ChatbotService {
  private readonly requestWindows = new Map<string, { count: number; resetAt: number }>()

  constructor(
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
  ) {}

  async reply(
    messages: ChatbotMessageDto[],
    clientIp: string,
    userId: string | null = null,
    assistantType: 'support' | 'tutor' = 'tutor',
  ) {
    this.enforceRateLimit(clientIp)
    const apiKey = process.env.CHATBOT_API_KEY?.trim()
    const configuredEndpoint = process.env.CHATBOT_API_URL?.trim()
    const configuredModel = process.env.CHATBOT_MODEL?.trim()
    const endpoint = configuredEndpoint || 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
    const model = configuredModel || 'gemini-3.6-flash'

    if (messages.length === 0 || messages[messages.length - 1]?.role !== 'user') {
      throw new BadRequestException('أرسل رسالة مستخدم صالحة للمساعد.')
    }

    if (!apiKey && !configuredEndpoint && !configuredModel) {
      const question = messages[messages.length - 1].content
      const response = this.replyFromLocalHelp(question)
      await this.recordInteraction(question, response.content, response.mode, userId)
      return response
    }

    if (!apiKey) {
      throw new ServiceUnavailableException('أضف مفتاح API للمساعد إلى ملف .env لإكمال الاتصال.')
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 120_000)
    let response: globalThis.Response | null = null
    let result: { choices?: Array<{ message?: { content?: string } }> } | null = null
    try {
      const recentMessages = messages
        .slice(assistantType === 'support' ? -6 : -8)
        .map((message) => ({ ...message, content: message.content.slice(0, 1_200) }))
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: assistantType === 'support'
                ? 'أنت مساعد منصة AGRI BATTLE. أجب بلغة المستخدم بإيجاز ووضوح عن المنصة، ولا تدّعِ الوصول للحسابات أو النتائج أو الإدارة ولا تخترع ميزات. للأسئلة الزراعية المتعمقة وجّه المستخدم للمعلّم. لا تخترع جرعات مبيدات أو أسمدة؛ اطلب المحصول والمنطقة والتحاليل ومرحلة النمو قبل أي توصية حقلية.'
                : 'أنت المعلّم الزراعي في AGRI BATTLE. أجب بلغة المستخدم بإجابة مباشرة وشرح واضح ومثال أو سؤال مراجعة عند الحاجة. لا تدّعِ الوصول للحسابات أو النتائج. لا تخترع مصادر أو جرعات أسمدة أو مبيدات أو ري؛ اطلب المحصول والمنطقة وتحليل التربة/الماء ومرحلة النمو قبل التوصية، ووضّح عدم اليقين في القرارات عالية الأثر.',
            },
            ...recentMessages,
          ],
          max_tokens: assistantType === 'support' ? 240 : 480,
        }),
        signal: controller.signal,
      })
      if (response.ok) {
        result = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new ServiceUnavailableException('انتهت مهلة الاتصال بمزوّد المساعد.')
      }
      if (response?.ok) {
        throw new ServiceUnavailableException('أعاد مزوّد المساعد استجابة غير صالحة.')
      }
      throw new ServiceUnavailableException('تعذّر الاتصال بمزوّد المساعد.')
    } finally {
      clearTimeout(timeout)
    }

    if (!response || !response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new ServiceUnavailableException('رفض مزوّد المساعد مفتاح API؛ تحقّق من صلاحيته.')
      }
      if (response.status === 429) {
        throw new ServiceUnavailableException('وصل مزوّد المساعد إلى حد الاستخدام؛ حاول لاحقًا.')
      }
      throw new ServiceUnavailableException(`مزوّد المساعد لم يقبل الطلب (HTTP ${response.status}).`)
    }

    const content = result?.choices?.[0]?.message?.content?.trim()
    if (!content) {
      throw new ServiceUnavailableException('لم يُرجع المزوّد إجابة صالحة.')
    }

    await this.recordInteraction(messages[messages.length - 1].content, content, 'ai', userId)
    return { role: 'assistant' as const, content, mode: 'ai' as const }
  }

  private async recordInteraction(question: string, response: string, mode: 'local' | 'ai', userId: string | null) {
    await this.database.db.prepare(`
      INSERT INTO ai_interactions (id, user_id, question, response, mode, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(randomUUID(), userId, question, response, mode, new Date().toISOString())
  }

  private replyFromLocalHelp(question: string) {
    const text = question.toLocaleLowerCase()
    const isArabic = /[\u0600-\u06ff]/.test(question)
    const topics: Array<{ matches: string[]; ar: string; en: string }> = [
      {
        matches: ['السلام عليكم', 'مرحبا', 'مرحبًا', 'أهلا', 'اهلا', 'hi', 'hello'],
        ar: 'وعليكم السلام! أقدر أساعدك في استخدام المنصة وبعض الموضوعات الزراعية. ما الذي تريد معرفته؟',
        en: 'Hello! I can help with the platform and selected agriculture topics. What would you like to know?',
      },
      {
        matches: ['حساب', 'تسجيل', 'login', 'register', 'account'],
        ar: 'تقدر تنشئ حسابًا بالبريد الإلكتروني وكلمة المرور أو تسجل الدخول من أعلى الصفحة. الحسابات محفوظة على خادم AGRI BATTLE، ولا نستخدم SMS.',
        en: 'Create an account with your email and password, or log in from the top bar. Accounts are stored by the AGRI BATTLE server; SMS is not used.',
      },
      {
        matches: ['كلمة المرور', 'password', 'reset', 'استعادة'],
        ar: 'استعادة كلمة المرور عبر البريد لم تُفعّل بعد لأن خدمة البريد لم تُضبط. لا ترسل كلمة مرورك في المحادثة.',
        en: 'Email password recovery is not enabled because an email provider has not been configured. Never share your password in chat.',
      },
      {
        matches: ['ترتيب', 'متصدر', 'leaderboard', 'ranking', 'points', 'نقاط'],
        ar: 'تُعرض نقاط الترتيب بعد اكتمال المواجهات واعتماد نتائجها.',
        en: 'Leaderboard points are shown after matches are completed and their results are approved.',
      },
      {
        matches: ['مسابقة', 'مباراة', 'competition', 'match', 'tournament', 'بطولة'],
        ar: 'التدريب ومواجهات 1 ضد 1 متاحة عند وجود أسئلة في البنك ولاعبين متصلين. التدريب لا يمنح نقاطًا، أما نتيجة المواجهة فتحسبها قاعدة البيانات. لا توجد بطولة متاحة للتسجيل الآن.',
        en: 'Practice and 1v1 duels are available when the question bank has entries and two players are online. Practice gives no points; duel results are scored by the database. No tournament is open for registration right now.',
      },
      {
        matches: ['مؤسس', 'ادمن', 'إدارة', 'admin', 'founder'],
        ar: 'لوحة المؤسس تتيح إدارة بنك الأسئلة لحساب الحداد فقط. لا تُمنح الصلاحية من الواجهة، ويجب تهيئة الحساب من جهاز الخادم.',
        en: 'The founder console manages the question bank for the verified founder only. Admin access cannot be granted from the UI; the founder account must be set up on the server.',
      },
      {
        matches: ['لغة', 'عربي', 'إنجليزي', 'language', 'theme', 'dark', 'light', 'مظهر'],
        ar: 'تقدر تغيّر اللغة بين العربية والإنجليزية، والمظهر بين الفاتح والداكن من أزرار أعلى الصفحة.',
        en: 'Use the top-bar controls to switch between Arabic and English, and between light and dark themes.',
      },
      {
        matches: ['التمثيل الضوئي', 'البناء الضوئي', 'photosynthesis'],
        ar: 'الفكرة الأساسية: البناء الضوئي يحوّل النبات به طاقة الضوء إلى طاقة كيميائية مخزنة في السكريات. الخطوات: تمتص الأوراق الضوء بالكلوروفيل، يدخل ثاني أكسيد الكربون عبر الثغور، وتصل المياه من الجذور؛ فينتج السكر ويُطلق الأكسجين. مثال: ضعف الضوء قد يقلل تصنيع المادة الجافة حتى لو توفر الماء. للمراجعة: من أين يأتي الكربون الذي يدخل في السكر؟',
        en: 'Core idea: photosynthesis converts light energy into chemical energy stored in sugars. Step by step, chlorophyll captures light, carbon dioxide enters through stomata, and water arrives from roots; sugar is formed and oxygen is released. Example: low light can reduce dry-matter production even when water is available. Check yourself: where does the carbon in the sugar come from?',
      },
      {
        matches: ['ملوحة', 'ملوحة التربة', 'salinity', 'saline soil'],
        ar: 'الفكرة: الأملاح الذائبة تجعل امتصاص الماء أصعب على الجذور، وقد تسبب سمية أيونات أو اختلالًا غذائيًا. لا يكفي شكل النبات لتشخيص الملوحة؛ ابدأ بقياس التوصيل الكهربائي لماء الري والتربة، وراجع الصرف وجودة المياه. تجنب الغسيل أو إضافة الجبس دون تحليل، لأن القرار يعتمد على نوع التربة والصوديوم والصرف. للمراجعة: كيف يمكن للتربة أن تبدو رطبة بينما يعاني النبات من صعوبة امتصاص الماء؟',
        en: 'Key idea: dissolved salts make water harder for roots to absorb and may cause ion toxicity or nutrient imbalance. Plant appearance alone cannot diagnose salinity; measure soil and irrigation-water electrical conductivity and check drainage and water quality. Do not prescribe leaching or gypsum without tests—the decision depends on soil type, sodium, and drainage. Check yourself: why can a wet soil still make water uptake difficult?',
      },
      {
        matches: ['الري', 'ري النبات', 'irrigation', 'watering'],
        ar: 'ابدأ من احتياج منطقة الجذور، لا من جدول ثابت: نوع المحصول ومرحلة النمو وملمس التربة والطقس والصرف كلها تغيّر كمية وتوقيت الري. افحص رطوبة التربة قرب الجذور، وراقب تجمع الماء أو الذبول، ثم عدّل تدريجيًا. لا أستطيع تحديد كمية أو موعد دقيقين دون معرفة المحصول والمنطقة ونوع التربة ومصدر المياه. سؤال مراجعة: لماذا قد يحتاج محصولان في التربة نفسها إلى توقيت ري مختلف؟',
        en: 'Start with the root zone, not a fixed calendar: crop, growth stage, soil texture, weather, and drainage all change irrigation timing and amount. Check soil moisture near roots, watch for ponding or wilting, and adjust gradually. I cannot give an exact schedule without the crop, region, soil, and water source. Check yourself: why might two crops in the same soil need different irrigation timing?',
      },
      {
        matches: ['تحليل التربة', 'حموضة التربة', 'ph التربة', 'soil test', 'soil pH'],
        ar: 'تحليل التربة يحوّل قرار التسميد من التخمين إلى القياس. أهم ما تبدأ به: pH، الملوحة/EC، المادة العضوية، والعناصر المتاحة بحسب المحصول. تؤثر الحموضة في ذوبان العناصر وتيسرها؛ لذلك لا تعالج pH أو تضف مخصبًا قبل قراءة التحليل وطريقة أخذ العينة. خذ عينات ممثلة من أجزاء الحقل المتجانسة واتبع تعليمات المختبر. للمراجعة: لماذا لا تكفي عينة من نقطة واحدة للحقل كله؟',
        en: 'A soil test replaces fertilizer guesswork with measurements. Start with pH, salinity/EC, organic matter, and crop-relevant available nutrients. pH affects nutrient solubility and availability, so do not amend soil before interpreting the test and sampling method. Take representative samples from uniform field areas and follow the lab protocol. Check yourself: why is one spot not representative of an entire field?',
      },
      {
        matches: ['تسميد', 'سماد', 'npk', 'fertilizer', 'fertiliser', 'nitrogen', 'phosphorus', 'potassium'],
        ar: 'قاعدة الأستاذ هنا: لا توجد جرعة سماد واحدة تصلح لكل الحقول. حدّد المحصول ومرحلة النمو، ثم استخدم تحليل التربة/الماء واحتياج المحصول وتوصية محلية لحساب النوع والكمية والتوقيت. الإفراط قد يضر النبات والمياه والميزانية. اكتب لي المحصول والمنطقة ونتيجة التحليل لأساعدك في فهمها، لا في اختراع جرعة.',
        en: 'The teaching rule: there is no single fertilizer rate for every field. Identify the crop and growth stage, then use soil/water tests, crop requirements, and local recommendations to choose product, rate, and timing. Excess fertilizer can harm crops, water, and budgets. Share the crop, region, and test results if you want help interpreting them—not an invented rate.',
      },
      {
        matches: ['دورة زراعية', 'تناوب المحاصيل', 'crop rotation', 'crop sequence'],
        ar: 'التناوب يعني تغيير المحاصيل المتعاقبة في الحقل وفق عائلاتها واحتياجاتها. يفيد في كسر دورات بعض الآفات والأمراض، وتوزيع استنزاف العناصر، وتحسين إدارة المخلفات؛ لكنه لا يضمن وحده القضاء على الآفة. مثال: إدخال محصول من عائلة مختلفة قد يقطع عائلًا مناسبًا لممرض متخصص. للمراجعة: لماذا يهم اختلاف العائلة النباتية لا اختلاف اسم الصنف فقط؟',
        en: 'Rotation changes the sequence of crops by plant family and resource needs. It can disrupt some pest and disease cycles, diversify nutrient demand, and improve residue management, but does not guarantee pest elimination. For example, a different crop family may break the host cycle of a specialized pathogen. Check yourself: why does changing the plant family matter more than changing cultivar name alone?',
      },
      {
        matches: ['مكافحة آفات', 'مكافحة متكاملة', 'pest management', 'integrated pest'],
        ar: 'المكافحة المتكاملة تبدأ بالتعرّف الصحيح على الآفة ومراقبة شدتها، ثم تدمج الوقاية والممارسات الزراعية والأعداء الحيوية والخيارات المسموح بها عند الحاجة. لا تستخدم مبيدًا اعتمادًا على صورة أو اسم شائع فقط؛ اتبع الملصق الرسمي وفترة الأمان ووسائل الوقاية، واستشر الإرشاد المحلي. للمراجعة: لماذا تأتي المراقبة والتشخيص قبل اختيار وسيلة المكافحة؟',
        en: 'Integrated pest management starts with correct identification and monitoring, then combines prevention, cultural practices, biological control, and approved interventions only when needed. Do not select a pesticide from a photo or common name alone; follow the registered label, pre-harvest interval, and protective measures, and consult local extension. Check yourself: why should monitoring and diagnosis come before choosing a control?',
      },
    ]
    const topic = topics.find((entry) => entry.matches.some((match) => text.includes(match)))
    const content = topic
      ? (isArabic ? topic.ar : topic.en)
      : (isArabic
        ? 'أنا مساعد AGRI BATTLE المحلي. أستطيع المساعدة في استخدام المنصة وبعض الموضوعات الزراعية المحددة. لا تتوفر إجابات عامة بالذكاء الاصطناعي حاليًا لأن مزوّد الذكاء الاصطناعي غير مُعدّ.'
        : 'I am AGRI BATTLE’s local assistant. I can help with using the platform and selected agriculture topics. General AI answers are unavailable because an AI provider has not been configured.')
    return { role: 'assistant' as const, content, mode: 'local' as const }
  }

  private enforceRateLimit(clientIp: string) {
    const now = Date.now()
    for (const [ip, window] of this.requestWindows) {
      if (window.resetAt <= now) this.requestWindows.delete(ip)
    }
  
    const current = this.requestWindows.get(clientIp)
    if (current && current.count >= 60) {
      throw new HttpException(
        'وصلت للحد المؤقت لرسائل المساعد. حاول بعد دقيقة.',
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }

    if (current) {
      current.count += 1
      return
    }
    this.requestWindows.set(clientIp, { count: 1, resetAt: now + 60_000 })
  }
}
