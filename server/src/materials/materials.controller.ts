import { Controller, Get, Inject, NotFoundException, Param, StreamableFile } from '@nestjs/common'
import { createReadStream, existsSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { DatabaseService } from '../database/database.service.js'

const allowedTypes = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
])

@Controller('api/materials')
export class MaterialsController {
  constructor(
    @Inject(DatabaseService)
    private readonly database: DatabaseService,
  ) {}

  @Get()
  async listPublished() {
    const materials = (await this.database.db.prepare(`
      SELECT id, title, subject, content_type, description, external_url,
        file_name, file_mime, file_size, created_at, updated_at
      FROM learning_materials
      WHERE is_published = 1
      ORDER BY updated_at DESC
      LIMIT 500
    `).all()).map((row) => ({
      id: String(row.id),
      title: String(row.title),
      subject: String(row.subject),
      contentType: String(row.content_type),
      description: String(row.description),
      externalUrl: String(row.external_url),
      fileUrl: row.file_name === null ? null : `/api/materials/${encodeURIComponent(String(row.id))}/file`,
      fileMime: row.file_mime === null ? null : String(row.file_mime),
      fileSize: row.file_size === null ? null : Number(row.file_size),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }))
    return { materials }
  }

  @Get(':id/file')
  async getPublishedFile(@Param('id') materialId: string) {
    const material = await this.database.db.prepare(`
      SELECT file_name, file_mime, file_data FROM learning_materials
      WHERE id = ? AND is_published = 1
    `).get(materialId) as {
      file_name: string | null
      file_mime: string | null
      file_data: Uint8Array | null
    } | undefined
    if (!material?.file_name || !material.file_mime || !allowedTypes.has(material.file_mime)) {
      throw new NotFoundException('الملف غير موجود أو غير منشور.')
    }

    if (material.file_data) {
      return new StreamableFile(Buffer.from(material.file_data as Uint8Array), {
        type: material.file_mime,
        disposition: 'inline',
      })
    }

    const filePath = resolve(this.database.materialsDirectory, material.file_name)
    if (dirname(filePath) !== this.database.materialsDirectory || basename(filePath) !== material.file_name || !existsSync(filePath)) {
      throw new NotFoundException('الملف غير موجود أو غير منشور.')
    }
    return new StreamableFile(createReadStream(filePath), {
      type: material.file_mime,
      disposition: 'inline',
    })
  }
}
