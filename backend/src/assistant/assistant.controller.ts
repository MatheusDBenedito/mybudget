import {
    BadRequestException,
    Body,
    Controller,
    Get,
    Headers,
    Post,
    Put,
    UploadedFile,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
    CurrentUser,
    RequireSuperAdmin,
    type AuthUserPayload,
} from '../auth/decorators/permissions.decorator';
import type { ChatTurnMessage, LlmProvider } from './assistant-llm.client';
import type { PendingAssistantAction } from './assistant-tools.definition';
import { AssistantService } from './assistant.service';

@RequireSuperAdmin()
@Controller('assistant')
export class AssistantController {
    constructor(private readonly assistantService: AssistantService) {}

    @Get('status')
    status(@CurrentUser() user: AuthUserPayload) {
        return this.assistantService.getStatus(user.userId);
    }

    @Get('settings')
    getSettings(@CurrentUser() user: AuthUserPayload) {
        return this.assistantService.getSettings(user.userId);
    }

    @Put('settings')
    updateSettings(
        @CurrentUser() user: AuthUserPayload,
        @Body()
        body: {
            defaultProvider?: LlmProvider;
            geminiApiKey?: string | null;
            geminiModel?: string | null;
            anthropicApiKey?: string | null;
            anthropicWorkspaceId?: string | null;
            claudeModel?: string | null;
        },
    ) {
        return this.assistantService.updateSettings(user.userId, body ?? {});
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
        @Headers('x-workspace-id') headerWorkspaceId: string | undefined,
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
        const workspaceId = await this.assistantService.resolveWorkspaceId(user.userId, headerWorkspaceId);

        return this.assistantService.chat({
            userId: user.userId,
            workspaceId,
            userName: user.name,
            messages: messages.slice(-16),
            provider,
            fileBuffer: file?.buffer,
            fileName: file?.originalname,
            pdfPassword,
        });
    }

    @Post('confirm-action')
    async confirmAction(
        @CurrentUser() user: AuthUserPayload,
        @Headers('x-workspace-id') headerWorkspaceId: string | undefined,
        @Body() body: { action: PendingAssistantAction },
    ) {
        if (!body?.action?.type) {
            throw new BadRequestException('Ação inválida.');
        }
        const workspaceId = await this.assistantService.resolveWorkspaceId(user.userId, headerWorkspaceId);
        return this.assistantService.confirmAction(workspaceId, body.action);
    }
}
