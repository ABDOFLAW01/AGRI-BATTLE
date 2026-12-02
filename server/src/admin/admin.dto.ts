import { Type } from 'class-transformer'
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator'

export class AddFounderDto {
  @IsEmail()
  @MaxLength(254)
  email!: string
}

export class RemoveAccountDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string
}

export class UpdateAdminUserDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000000)
  targetPoints!: number
}

export class UpdateAdminUserRoleDto {
  @IsIn(['PLAYER', 'ADMIN', 'FOUNDER'])
  role!: 'PLAYER' | 'ADMIN' | 'FOUNDER'
}

export class AddUserNoteDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  note!: string
}

export class CreateExamDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  subject!: string

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(60)
  @Max(14400)
  timeLimitSeconds?: number
}

export class UpdateExamStatusDto {
  @IsIn(['DRAFT', 'PUBLISHED'])
  status!: 'DRAFT' | 'PUBLISHED'
}

export class CreateMaterialDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  title!: string

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  subject!: string

  @IsIn(['book', 'lesson', 'explanation', 'image', 'video'])
  contentType!: 'book' | 'lesson' | 'explanation' | 'image' | 'video'

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  externalUrl?: string
}
