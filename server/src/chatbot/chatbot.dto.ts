import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator'
import { Type } from 'class-transformer'

export class ChatbotMessageDto {
  @IsIn(['user', 'assistant'])
  role!: 'user' | 'assistant'

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  content!: string
}

export class ChatbotRequestDto {
  @IsOptional()
  @IsIn(['support', 'tutor'])
  assistantType?: 'support' | 'tutor'

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ChatbotMessageDto)
  messages!: ChatbotMessageDto[]
}
