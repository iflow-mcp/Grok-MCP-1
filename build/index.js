#!/usr/bin/env node
/**
 * Grok Image Generator MCP Server
 * Implements AI image generation capabilities using the xAI/Grok API.
 * Provides tools for generating images based on text prompts.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, ErrorCode, McpError, } from "@modelcontextprotocol/sdk/types.js";
import axios from "axios";
/**
 * Retrieve the xAI API key from environment variables.
 * This can be provided in the MCP server configuration.
 */
let XAI_API_KEY = process.env.X_AI_API_KEY || "";
/**
 * Create an MCP server with capabilities for AI image generation tools.
 */
const server = new Server({
    name: "grokart",
    version: "0.1.0",
}, {
    capabilities: {
        tools: {},
    },
});
/**
 * Axios instance for making API calls to xAI API.
 */
const xaiApi = axios.create({
    baseURL: "https://api.x.ai/v1",
    headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${XAI_API_KEY}`,
    },
});
/**
 * Handler that lists available tools.
 * Exposes image generation tool that let clients generate images.
 */
server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
        tools: [
            {
                name: "generate_image",
                description: "Generate images using Grok-2-image model based on a text prompt",
                inputSchema: {
                    type: "object",
                    properties: {
                        prompt: {
                            type: "string",
                            description: "Text description of the image you want to generate"
                        },
                        n: {
                            type: "number",
                            description: "Number of images to generate (1-10, default: 1)",
                            minimum: 1,
                            maximum: 10,
                            default: 1
                        },
                        response_format: {
                            type: "string",
                            description: "Format of the generated images ('url' or 'b64_json')",
                            enum: ["url", "b64_json"],
                            default: "url"
                        }
                    },
                    required: ["prompt"]
                }
            },
            {
                name: "set_api_key",
                description: "Set the xAI API key for image generation",
                inputSchema: {
                    type: "object",
                    properties: {
                        api_key: {
                            type: "string",
                            description: "Your xAI API key"
                        }
                    },
                    required: ["api_key"]
                }
            }
        ]
    };
});
/**
 * Handler for the tools.
 * Supports both generate_image and set_api_key tools.
 */
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name === "set_api_key") {
        const args = request.params.arguments;
        const apiKey = args?.api_key;
        if (!apiKey || typeof apiKey !== "string") {
            throw new McpError(ErrorCode.InvalidParams, "A valid API key is required");
        }
        XAI_API_KEY = apiKey;
        // Update the axios instance with the new API key
        xaiApi.defaults.headers["Authorization"] = `Bearer ${XAI_API_KEY}`;
        return {
            content: [{
                    type: "text",
                    text: "API key has been set successfully"
                }]
        };
    }
    if (request.params.name !== "generate_image") {
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${request.params.name}`);
    }
    // Extract and validate parameters
    const args = request.params.arguments;
    const prompt = args?.prompt;
    const n = args?.n || 1;
    const responseFormat = args?.response_format || "url";
    if (!prompt || typeof prompt !== "string") {
        throw new McpError(ErrorCode.InvalidParams, "A text prompt is required");
    }
    if (!XAI_API_KEY) {
        throw new McpError(ErrorCode.InvalidParams, "API key not set. Please use the set_api_key tool first or set X_AI_API_KEY environment variable");
    }
    if (n < 1 || n > 10 || !Number.isInteger(n)) {
        throw new McpError(ErrorCode.InvalidParams, "Number of images (n) must be an integer between 1 and 10");
    }
    if (responseFormat !== "url" && responseFormat !== "b64_json") {
        throw new McpError(ErrorCode.InvalidParams, "response_format must be either 'url' or 'b64_json'");
    }
    try {
        // Make API call to xAI image generation endpoint
        const response = await xaiApi.post("/images/generations", {
            model: "grok-2-image",
            prompt,
            n,
            response_format: responseFormat
        });
        // Format the response to send back to the client
        const images = response.data.data;
        const revisedPrompt = images[0].revised_prompt || prompt;
        const result = {
            generated_images: images.map((img, index) => ({
                index,
                image_type: responseFormat,
                [responseFormat]: responseFormat === "url" ? img.url : img.b64_json
            })),
            revised_prompt: revisedPrompt,
            original_prompt: prompt,
            num_images: images.length
        };
        return {
            content: [{
                    type: "text",
                    text: JSON.stringify(result, null, 2)
                }]
        };
    }
    catch (error) {
        console.error("Error calling xAI API:", error);
        if (axios.isAxiosError(error)) {
            const statusCode = error.response?.status || 500;
            const errorMessage = error.response?.data?.error?.message || error.message;
            throw new McpError(ErrorCode.InternalError, `xAI API Error (${statusCode}): ${errorMessage}`);
        }
        throw new McpError(ErrorCode.InternalError, `Error generating image: ${String(error)}`);
    }
});
/**
 * Start the server using stdio transport.
 * This allows the server to communicate via standard input/output streams.
 */
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("Grok Image Generator MCP server running on stdio");
}
main().catch((error) => {
    console.error("Server error:", error);
    process.exit(1);
});
