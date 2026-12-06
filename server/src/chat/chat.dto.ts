import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator'

export class SendChatMessageDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  content?: string
}

export class EditChatMessageDto {
  @IsString()
  @MaxLength(2000)
  content!: string
}

export class ReportChatMessageDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string
}

export class ReactChatMessageDto {
  @IsIn(['👍', '❤️', '😂', '😮', '😢', '🙏'])
  emoji!: '👍' | '❤️' | '😂' | '😮' | '😢' | '🙏'
}
