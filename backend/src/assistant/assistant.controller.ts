import {
    BadRequestException,
    Body,
    Controller,
    Get,
    Post,
    UploadedFile,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
    CurrentUser,
    CurrentWorkspace,
    RequireSuperAdmin,
    type AuthUserPayload,
    type WorkspaceRequestContext,
} from '../auth/decorators/permissions.decorator';
import type { ChatTurnMessage, LlmProvider } from './assistant-llm.client';
import type { PendingAssistantAction } from './assistant-tools.definition';
import { AssistantService } from './assistant.service';

@RequireSuperAdmin()
@Controller('assistant')
export class AssistantController {
    constructor(private readonly assistantService: AssistantService) {}

    @Get('status')
    status() {
        return this.assistantService.getStatus();
    }

    @Post('chat')
    @UseInterceptors(
        FileInterceptor('file', {
            storage: memoryStorage(),
            limits: { fileSize: 20 * 1024 * 1024 },
        }),
    )
    async chat(
        @CurrentUser() user: AuthUserPayload,
        @CurrentWorkspace() ctx: WorkspaceRequestContext,
        @Body() body: any,
        @UploadedFile() file?: Express.Multer.File,
    ) {
        let messages: ChatTurnMessage[] = [];
        if (typeof body?.messages === 'string') {
            try {
                messages = JSON.parse(body.messages);
            } catch {
                throw new BadRequestException('Formato inválido para messages.');
            }
        } else if (Array.isArray(body?.messages)) {
            messages = body.messages;
        }

        if (!Array.isArray(messages) || messages.length === 0) {
            throw new BadRequestException('Envie ao menos uma mensagem.');
        }

        const provider: LlmProvider | undefined =
            body?.provider === 'claude' || body?.provider === 'gemini' ? body.provider : undefined;
        const pdfPassword = typeof body?.pdfPassword === 'string' ? body.pdfPassword.trim() : undefined;

        return this.assistantService.chat({
            workspaceId: ctx.workspaceId,
            userName: user.name,
            messages: messages.slice(-16),
            provider,
            fileBuffer: file?.buffer,
            fileName: file?.originalname,
            pdfPassword,
        });
    }

    @Post('confirm-action')
    confirmAction(
        @CurrentWorkspace() ctx: WorkspaceRequestContext,
        @Body() body: { action: PendingAssistantAction },
    ) {
        if (!body?.action?.type) {
            throw new BadRequestException('Ação inválida.');
        }
        return this.assistantService.confirmAction(ctx.workspaceId, body.action);
    }
}
