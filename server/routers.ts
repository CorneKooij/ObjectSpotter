import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router, protectedProcedure } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createDetection, getDetectionById, getUserDetections, updateDetection, deleteDetection, getUserSettings, upsertUserSettings } from "./db";
import { invokeLLM } from "./_core/llm";
import { InsertUserSettings } from "../drizzle/schema";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),

  detection: router({
    upload: protectedProcedure
      .input(z.object({
        fileName: z.string(),
        mimeType: z.string(),
        imageWidth: z.number(),
        imageHeight: z.number(),
        imageUrl: z.string(),
        imageKey: z.string(),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          const detection = await createDetection({
            userId: ctx.user.id,
            fileName: input.fileName,
            mimeType: input.mimeType,
            imageWidth: input.imageWidth,
            imageHeight: input.imageHeight,
            imageUrl: input.imageUrl,
            imageKey: input.imageKey,
            status: 'pending',
          });
          
          return detection;
        } catch (error) {
          console.error('Error creating detection:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Failed to create detection' });
        }
      }),
    
    detect: protectedProcedure
      .input(z.object({
        detectionId: z.number(),
        confidenceThreshold: z.number().min(0).max(100).default(50),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          const detection = await getDetectionById(input.detectionId);
          
          if (!detection) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Detection not found' });
          }
          
          if (detection.userId !== ctx.user.id) {
            throw new TRPCError({ code: 'FORBIDDEN', message: 'Unauthorized' });
          }
          
          // Call OpenAI Vision API for object detection
          const detectionResult = await invokeLLM({
            messages: [
              {
                role: 'system',
                content: `You are an object detection expert. Analyze the provided image and detect all objects present. 
Return a JSON response with the following structure:
{
  "objects": [
    {
      "label": "object name",
      "confidence": 0.95,
      "bbox": {
        "x": 0.1,
        "y": 0.2,
        "width": 0.3,
        "height": 0.4
      }
    }
  ]
}
Bounding box coordinates should be normalized (0-1) relative to image dimensions.
Only include objects with confidence >= ${input.confidenceThreshold / 100}.`,
              },
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'Detect all objects in this image and return the results as JSON.',
                  },
                  {
                    type: 'image_url',
                    image_url: {
                      url: detection.imageUrl,
                      detail: 'high',
                    },
                  },
                ] as any,
              },
            ] as any,
            response_format: {
              type: 'json_schema',
              json_schema: {
                name: 'object_detection',
                strict: true,
                schema: {
                  type: 'object',
                  properties: {
                    objects: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          label: { type: 'string' },
                          confidence: { type: 'number' },
                          bbox: {
                            type: 'object',
                            properties: {
                              x: { type: 'number' },
                              y: { type: 'number' },
                              width: { type: 'number' },
                              height: { type: 'number' },
                            },
                            required: ['x', 'y', 'width', 'height'],
                          },
                        },
                        required: ['label', 'confidence', 'bbox'],
                      },
                    },
                  },
                  required: ['objects'],
                  additionalProperties: false,
                },
              },
            },
          });
          
          const processingTime = Date.now() - Date.now();
          const messageContent = detectionResult.choices[0].message.content;
          const detectionData = typeof messageContent === 'string' ? messageContent : JSON.stringify(messageContent);
          
          await updateDetection(input.detectionId, {
            detectionData,
            processingTime,
            status: 'completed',
            confidenceThreshold: input.confidenceThreshold,
          });
          
          return {
            success: true,
            data: JSON.parse(detectionData || '{}'),
          };
        } catch (error) {
          console.error('Error during detection:', error);
          
          const errorMessage = error instanceof Error ? error.message : 'Unknown error';
          await updateDetection(input.detectionId, {
            status: 'failed',
            errorMessage,
          });
          
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Detection failed' });
        }
      }),
    
    getHistory: protectedProcedure
      .input(z.object({
        limit: z.number().default(50),
        offset: z.number().default(0),
      }))
      .query(async ({ ctx, input }) => {
        try {
          const detections = await getUserDetections(ctx.user.id, input.limit, input.offset);
          return detections;
        } catch (error) {
          console.error('Error fetching detection history:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Failed to fetch history' });
        }
      }),
    
    getById: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        try {
          const detection = await getDetectionById(input.id);
          
          if (!detection) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Detection not found' });
          }
          
          if (detection.userId !== ctx.user.id) {
            throw new TRPCError({ code: 'FORBIDDEN', message: 'Unauthorized' });
          }
          
          return detection;
        } catch (error) {
          console.error('Error fetching detection:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Failed to fetch detection' });
        }
      }),
    
    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        try {
          const detection = await getDetectionById(input.id);
          
          if (!detection) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Detection not found' });
          }
          
          if (detection.userId !== ctx.user.id) {
            throw new TRPCError({ code: 'FORBIDDEN', message: 'Unauthorized' });
          }
          
          await deleteDetection(input.id);
          return { success: true };
        } catch (error) {
          console.error('Error deleting detection:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Failed to delete detection' });
        }
      }),
  }),
  
  settings: router({
    get: protectedProcedure.query(async ({ ctx }) => {
      try {
        const settings = await getUserSettings(ctx.user.id);
        return settings || {
          userId: ctx.user.id,
          defaultConfidenceThreshold: 50,
          enableAudioFeedback: false,
          preferredLanguage: 'en',
          darkMode: false,
        };
      } catch (error) {
        console.error('Error fetching settings:', error);
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Failed to fetch settings' });
      }
    }),
    
    update: protectedProcedure
      .input(z.object({
        defaultConfidenceThreshold: z.number().min(0).max(100).optional(),
        enableAudioFeedback: z.boolean().optional(),
        preferredLanguage: z.string().optional(),
        darkMode: z.boolean().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          const updateData: Record<string, any> = {};
          
          if (input.defaultConfidenceThreshold !== undefined) {
            updateData.defaultConfidenceThreshold = input.defaultConfidenceThreshold;
          }
          if (input.enableAudioFeedback !== undefined) {
            updateData.enableAudioFeedback = input.enableAudioFeedback ? 1 : 0;
          }
          if (input.preferredLanguage !== undefined) {
            updateData.preferredLanguage = input.preferredLanguage;
          }
          if (input.darkMode !== undefined) {
            updateData.darkMode = input.darkMode ? 1 : 0;
          }
          
          await upsertUserSettings(ctx.user.id, updateData as Partial<InsertUserSettings>);
          
          const settings = await getUserSettings(ctx.user.id);
          return settings;
        } catch (error) {
          console.error('Error updating settings:', error);
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Failed to update settings' });
        }
      }),
  }),
});

export type AppRouter = typeof appRouter;
