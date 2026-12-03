import { IsOptional, IsString, MaxLength } from 'class-validator'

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
