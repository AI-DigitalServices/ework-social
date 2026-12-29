import {
  Controller, Get, Post, Patch, Delete,
  Body, Param, Query, UseGuards, Request,
} from '@nestjs/common';
import { SchedulerService } from './scheduler.service';
import { CreatePostDto } from './dto/create-post.dto';
import { JwtGuard } from '../auth/jwt.guard';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard';

@Controller('scheduler')
@UseGuards(JwtGuard, WorkspaceMemberGuard)
export class SchedulerController {
  constructor(private schedulerService: SchedulerService) {}

  @Get('posts')
  getPosts(@Query('workspaceId') workspaceId: string, @Query('archived') archived?: string) {
    return this.schedulerService.getPosts(workspaceId, archived === '1');
  }

  // req.workspaceRole is the role WorkspaceMemberGuard verified for body.workspaceId
  @Post('posts/archive')
  archivePosts(@Body() body: { workspaceId: string; ids: string[] }, @Request() req: any) {
    return this.schedulerService.archivePosts(body?.workspaceId, body?.ids, req.workspaceRole ?? 'NONE');
  }

  @Post('posts/unarchive')
  unarchivePosts(@Body() body: { workspaceId: string; ids: string[] }, @Request() req: any) {
    return this.schedulerService.unarchivePosts(body?.workspaceId, body?.ids, req.workspaceRole ?? 'NONE');
  }

  @Post('posts')
  createPost(@Body() dto: CreatePostDto, @Request() req: any) {
    // req.workspaceRole is the role WorkspaceMemberGuard verified for dto.workspaceId
    return this.schedulerService.createPost(dto, req.workspaceRole ?? 'NONE');
  }

  @Patch('posts/:id')
  updatePost(@Param('id') id: string, @Body() dto: Partial<CreatePostDto>, @Request() req: any) {
    return this.schedulerService.updatePost(id, dto, req.user.sub);
  }

  @Delete('posts/:id')
  deletePost(@Param('id') id: string, @Request() req: any) {
    return this.schedulerService.deletePost(id, req.user.sub);
  }

  @Post('posts/:id/retry')
  retryPost(@Param('id') id: string, @Request() req: any) {
    return this.schedulerService.retryPost(id, req.user.sub);
  }

  @Post('posts/:id/publish-now')
  publishNow(@Param('id') id: string, @Request() req: any) {
    return this.schedulerService.publishNow(id, req.user.sub);
  }

  @Get('posts/stats')
  getStats(@Query('workspaceId') workspaceId: string) {
    return this.schedulerService.getStats(workspaceId);
  }
}
