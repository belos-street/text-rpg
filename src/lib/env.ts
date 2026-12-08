import { z } from 'zod'

/**
 * AI 相关环境变量校验：拼写错误在首个请求就以明确文案暴露，
 * 而不是等到模型调用失败才在日志里出现 400/404。
 */

const aiEnvSchema = z.object({
  AI_BASE_URL: z.string().url('AI_BASE_URL 必须是合法 URL'),
  AI_MODEL: z.string().min(1, 'AI_MODEL 不能为空'),
  AI_API_KEY: z.string().optional(),
  AI_REASONING: z
    .enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh'])
    .optional(),
  AI_STRUCTURED: z.enum(['auto', 'on', 'off']).optional(),
  AI_TEMPERATURE: z.coerce.number().min(0).max(2).optional(),
  AI_MAX_TOKENS: z.coerce.number().int().positive().optional(),
  AI_CONTEXT_LENGTH: z.coerce.number().int().positive().optional()
})

/** @returns 错误文案；配置合法时返回 null */
export function checkAiEnv(): string | null {
  const result = aiEnvSchema.safeParse(process.env)
  if (result.success) return null
  const issue = result.error.issues[0]
  return `AI 配置不合法：${issue.path.join('.') || '环境变量'} ${issue.message}`
}
