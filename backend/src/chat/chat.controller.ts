import { Controller, Get, Post, Body, Query, Req, UseGuards } from '@nestjs/common';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ChatService } from './chat.service';
import { ChatGateway } from './chat.gateway';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { MessageSender } from '@prisma/client';

class SendMessageDto {
  @IsString()
  @MaxLength(500)
  content!: string;

  @IsOptional()
  @IsEnum(MessageSender)
  receiverType?: MessageSender;
}

@Controller('chat')
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly chatGateway: ChatGateway,
  ) {}

  @Get('messages/:rideId')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  async getChatMessages(
    @Req() req: any,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const userId: string = req.user.userId;
    const rideId: string = req.params.rideId;
    return this.chatService.getChatMessages(userId, rideId, {
      cursor,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('send/:rideId')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  async sendMessage(@Body() data: SendMessageDto, @Req() req: any) {
    const userId: string = req.user.userId;
    const rideId: string = req.params.rideId;
    const message = await this.chatService.sendMessage(userId, rideId, {
      content: data.content,
      receiverType: data.receiverType ?? MessageSender.DRIVER,
    });
    // The app sends over HTTP, so the room has to hear about it from here too:
    // only the socket path broadcast before, and the other side saw a new
    // message only after reopening the chat.
    this.chatGateway.server?.to(`ride:${rideId}`).emit('message:sent', message);
    return message;
  }

  @Post('mark-read/:rideId')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  async markMessagesAsRead(@Req() req: any) {
    const userId: string = req.user.userId;
    const rideId: string = req.params.rideId;
    await this.chatService.markMessagesAsRead(userId, rideId);
    return { success: true };
  }

  @Get('unread-count')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  async getUnreadCount(@Req() req: any) {
    return this.chatService.getUnreadCount(req.user.userId);
  }

  @Get('threads')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  async getThreads(@Req() req: any) {
    return this.chatService.getThreads(req.user.userId);
  }
}
