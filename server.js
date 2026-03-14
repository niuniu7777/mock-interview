import express from 'express';
import cors from 'cors';
import multer from 'multer';
import pdf from 'pdf-parse';
import mammoth from 'mammoth';
import OpenAI from 'openai';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config();

const app = express();
const upload = multer({ dest: 'uploads/' });

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());

const deepseek = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY || 'your-deepseek-api-key',
  baseURL: 'https://api.deepseek.com'
});

let interviewState = {
  resume: '',
  jd: '',
  questions: [],
  currentQuestionIndex: 0,
  answers: [],
  stage: 'resume'
};

app.post('/api/upload-resume', upload.single('resume'), async (req, res) => {
  try {
    const file = req.file;
    let content = '';

    if (file.mimetype === 'application/pdf') {
      const dataBuffer = fs.readFileSync(file.path);
      const data = await pdf(dataBuffer);
      content = data.text;
    } else if (file.mimetype.includes('word')) {
      const result = await mammoth.extractRawText({ path: file.path });
      content = result.value;
    }

    fs.unlinkSync(file.path);
    res.json({ content });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/start-interview', async (req, res) => {
  try {
    const { resume, jd } = req.body;
    interviewState = {
      resume,
      jd,
      questions: [],
      currentQuestionIndex: 0,
      answers: [],
      stage: 'resume'
    };

    const allQuestions = await generateAllQuestions(resume, jd);
    interviewState.questions = allQuestions;
    
    res.json({ questions: allQuestions });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/next-question', async (req, res) => {
  try {
    const { currentQuestion, userAnswer, questionIndex, resume, jd, previousAnswers } = req.body;
    
    res.json({ success: true, received: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/finish-interview', async (req, res) => {
  try {
    const { questions, answers, resume, jd } = req.body;
    
    const refinedScript = await generateRefinedScript(questions, answers);
    
    res.json({ refinedScript });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function generateAllQuestions(resume, jd) {
  const prompt = `
你是一个资深面试官。请根据以下简历生成10道独立的面试问题。

要求：
1. 每道题必须是独立的一个问题，不能包含多个小问题（如不能有"1." "2." "3."这样的拆分）
2. 问题要具体犀利，像真实面试
3. 不要用"请解释"、"请问"这样的开头，直接问核心问题
4. 每道题控制在30-50字左右

分三部分：
- 简历深挖（6道）：针对简历中最核心的1-2段经历深入细节
- 业务题（2道）：针对JD或产品基本功
- 行业题（2道）：行业趋势和AI影响

简历内容：
${resume}

${jd ? `目标岗位JD：\n${jd}` : ''}

请直接生成10个独立问题的JSON数组，格式：["问题1", "问题2", ...]
每个问题必须是完整的一句话，不能有多个问号或拆分问题。
`;

  const response = await deepseek.chat.completions.create({
    model: 'deepseek-chat',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7
  });

  try {
    const content = response.choices[0].message.content;
    const match = content.match(/\[[\s\S]*\]/);
    if (match) {
      return JSON.parse(match[0]);
    }
    return content.split('\n').filter(q => q.trim() && q.includes('？'));
  } catch {
    return getFallbackQuestions();
  }
}

function getFallbackQuestions() {
  return [
    "请详细介绍你简历中最核心的一个项目，你在其中担任什么角色？",
    "在这个项目中，你遇到最大的挑战是什么？你是如何解决的？",
    "项目的最终效果如何？你是如何评估的？",
    "你在项目中与团队成员是如何协作的？",
    "如果让你重新做这个项目，你会做出什么不同的决策？",
    "这个项目中最让你有成就感的是什么？",
    "你对这个岗位的核心业务是如何理解的？",
    "你觉得自己在这个岗位上的核心竞争力是什么？",
    "你对这个行业的未来发展趋势有什么看法？",
    "你认为AI技术会如何影响这个岗位的工作？"
  ];
}

async function generateInitialQuestions(resume, jd) {
  const prompt = `
你是一个资深面试官。请根据以下简历生成6道深挖简历的面试题。

要求：
1. 从简历中提取1-2段最核心的经历（项目/实习/作品）
2. 每题都要深入细节，连续追问
3. 问题要具体犀利，像真实面试
4. 不要评价或建议，只问问题

简历内容：
${resume}

${jd ? `目标岗位JD：\n${jd}` : ''}

请生成6道简历深挖问题，直接输出数组格式的问题列表，不要有其他文字。
`;

  const response = await deepseek.chat.completions.create({
    model: 'deepseek-chat',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7
  });

  try {
    const content = response.choices[0].message.content;
    const match = content.match(/\[[\s\S]*\]/);
    if (match) {
      return JSON.parse(match[0]);
    }
    return content.split('\n').filter(q => q.trim());
  } catch {
    return [
      "请详细介绍你简历中最核心的一个项目，你在其中担任什么角色？",
      "在这个项目中，你遇到最大的挑战是什么？你是如何解决的？",
      "项目的最终效果如何？你是如何评估的？",
      "你在项目中与团队成员是如何协作的？",
      "如果让你重新做这个项目，你会做出什么不同的决策？",
      "这个项目中最让你有成就感的是什么？"
    ];
  }
}

async function generateFollowUpQuestion(resume, answers, questionIndex) {
  const answersText = answers.map((a, i) => `Q${i+1}: ${a.question}\nA${i+1}: ${a.answer}`).join('\n\n');

  const prompt = `
你是面试官。用户刚刚回答了以下问题：

${answersText}

请基于以上回答，问一个更深入的追问问题。要求：
1. 发现模糊或跳跃的地方要指出并追问
2. 追问要具体犀利，直到信息充分
3. 每次只问1个问题
4. 不要评价或建议

直接输出问题，不要有其他文字。
`;

  const response = await deepseek.chat.completions.create({
    model: 'deepseek-chat',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7
  });

  return response.choices[0].message.content.trim();
}

async function generateBusinessQuestion(jd, answers, questionIndex) {
  const prompt = `
你是面试官。请根据以下JD生成业务题。

JD内容：
${jd}

用户之前回答的问题：
${answers.map((a, i) => `Q${i+1}: ${a.question}`).join('\n')}

这是第${questionIndex - 5}道业务题（岗位相关）。
请生成一道考察用户对岗位业务理解的问题。
问题要具体，从JD的核心领域、核心指标、典型场景里拆题。

直接输出问题，不要有其他文字。
`;

  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7
  });

  return response.choices[0].message.content.trim();
}

async function generateGeneralProductQuestion(answers, questionIndex) {
  const prompt = `
你是面试官。用户没有提供JD，请生成一道产品基本功问题。

用户之前回答的问题：
${answers.map((a, i) => `Q${i+1}: ${a.question}`).join('\n')}

这是第${questionIndex - 5}道题。
请生成一道考察产品基本功的问题，如需求分析、用户调研、数据分析等。

直接输出问题，不要有其他文字。
`;

  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7
  });

  return response.choices[0].message.content.trim();
}

async function generateIndustryQuestion(resume, jd, answers, questionIndex) {
  const prompt = `
你是面试官。请结合用户简历和行业趋势生成宏观行业题。

简历内容：
${resume}

${jd ? `目标岗位JD：\n${jd}` : ''}

用户之前回答的问题：
${answers.map((a, i) => `Q${i+1}: ${a.question}`).join('\n')}

这是第${questionIndex - 7}道行业题。
请生成一道考察用户对行业趋势、竞争格局、AI/新技术的理解的问题。
要结合用户做过的行业和目标岗位行业。

直接输出问题，不要有其他文字。
`;

  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7
  });

  return response.choices[0].message.content.trim();
}

async function generateRefinedScript(questions, answers) {
  const prompt = `
你是面试教练。请将以下面试回答润色成可直接背诵的逐字稿。

要求：
1. 保持原意，但让表达更专业、流畅
2. 使用STAR法则（Situation-Task-Action-Result）组织回答
3. 突出关键数据和成果
4. 每段回答200-300字左右
5. 口语化但专业

问题与回答：
${questions.map((q, i) => `Q${i+1}: ${q}\nA${i+1}: ${answers[i]?.answer || ''}`).join('\n\n')}

请以JSON数组格式输出，每项包含question和refinedAnswer字段。
`;

  const response = await deepseek.chat.completions.create({
    model: 'deepseek-chat',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7
  });

  try {
    const content = response.choices[0].message.content;
    const match = content.match(/\[[\s\S]*\]/);
    if (match) {
      return JSON.parse(match[0]);
    }
  } catch {
    return questions.map((q, i) => ({
      question: q,
      refinedAnswer: answers[i]?.answer || ''
    }));
  }
}

// 用于 Vercel 部署
export default app;

// 本地运行
if (require.main === module) {
  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}
