import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator'

export const AVATAR_KEYS = ['leaf', 'seed', 'sun', 'flower', 'tree', 'wheat'] as const

export class UpdateProfileDto {
  @IsString()
  @MinLength(2)
  @MaxLength(24)
  displayName!: string

  @IsString()
  @MaxLength(300)
  bio!: string

  @IsIn(AVATAR_KEYS)
  avatarKey!: typeof AVATAR_KEYS[number]

  @IsOptional()
  @IsString()
  @MinLength(7)
  @MaxLength(20)
  @Matches(/^\+?[0-9\s()-]+$/)
  phoneNumber?: string
}
