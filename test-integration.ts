#!/usr/bin/env node

/**
 * Integration test script for nano-banana MCP server
 * Tests server functionality without requiring a real Gemini API key
 */

import { spawn } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";

interface TestResult {
  name: string;
  passed: boolean;
  message: string;
}

class IntegrationTester {
  private results: TestResult[] = [];

  async runAllTests(): Promise<void> {
    console.log("Starting nano-banana MCP server integration tests...\n");

    try {
      await this.testProjectStructure();
      await this.testDependencies();
      await this.testBuildProcess();
      await this.testServerVersion();
      await this.testToolCallRejected(
        "generate_image forwards options",
        "generate_image",
        {
          prompt: "test",
          model: "gemini-3.1-flash-lite-image",
          useGoogleSearch: true,
        },
        "Google Search grounding is not supported",
      );
      // background is new: it must parse and not stop options reaching the handler.
      await this.testToolCallRejected(
        "edit_image forwards options with background",
        "edit_image",
        {
          imagePath: "/nonexistent/x.png",
          prompt: "test",
          model: "gemini-3.1-flash-lite-image",
          useGoogleSearch: true,
          background: "transparent",
          svg: true,
        },
        "Google Search grounding is not supported",
      );
      await this.testToolCallRejected(
        "upscale_image allows one image at 8K",
        "upscale_image",
        { imagePaths: ["/nonexistent/a.png", "/nonexistent/b.png"], imageSize: "8K" },
        "8K upscale takes one image at a time",
      );
      await this.testRegistryMetadata();
      await this.testConfigurationHandling();
      await this.testToolSchema();

      this.printResults();
    } catch (error) {
      console.error("Integration tests failed:", error);
      process.exit(1);
    }
  }

  private async testProjectStructure(): Promise<void> {
    const requiredFiles = [
      "package.json",
      "tsconfig.json",
      "src/index.ts",
      "README.md",
      ".gitignore",
      "biome.json",
    ];

    for (const file of requiredFiles) {
      try {
        await fs.access(path.join(process.cwd(), file));
        this.addResult(`Project structure - ${file}`, true, `${file} exists`);
      } catch {
        this.addResult(`Project structure - ${file}`, false, `${file} missing`);
      }
    }
  }

  private async testDependencies(): Promise<void> {
    try {
      const packageJson = JSON.parse(
        await fs.readFile(path.join(process.cwd(), "package.json"), "utf-8"),
      );

      const requiredDeps = [
        "@modelcontextprotocol/sdk",
        "@google/genai",
        "zod",
      ];

      for (const dep of requiredDeps) {
        if (packageJson.dependencies[dep]) {
          this.addResult(`Dependencies - ${dep}`, true, `${dep} found`);
        } else {
          this.addResult(`Dependencies - ${dep}`, false, `${dep} missing`);
        }
      }

      // dotenv must stay out: it writes to stdout, which corrupts the MCP
      // JSON-RPC stream on the stdio transport. Removed in 395f016.
      const forbiddenDeps = ["dotenv"];

      for (const dep of forbiddenDeps) {
        if (packageJson.dependencies[dep]) {
          this.addResult(
            `Dependencies - ${dep}`,
            false,
            `${dep} must not be a dependency (pollutes stdout, breaks MCP JSON-RPC)`,
          );
        } else {
          this.addResult(
            `Dependencies - ${dep}`,
            true,
            `${dep} correctly absent`,
          );
        }
      }

      try {
        await fs.access(path.join(process.cwd(), "node_modules"));
        this.addResult(
          "Dependencies - node_modules",
          true,
          "Dependencies installed",
        );
      } catch {
        this.addResult(
          "Dependencies - node_modules",
          false,
          "Run npm install first",
        );
      }
    } catch (error) {
      this.addResult(
        "Dependencies check",
        false,
        `Failed to check dependencies: ${error}`,
      );
    }
  }

  private async testBuildProcess(): Promise<void> {
    return new Promise<void>((resolve) => {
      const buildProcess = spawn("npm", ["run", "build"], {
        stdio: "pipe",
        cwd: process.cwd(),
      });

      let errorOutput = "";

      buildProcess.stderr?.on("data", (data) => {
        errorOutput += data.toString();
      });

      buildProcess.on("close", async (code) => {
        if (code === 0) {
          try {
            await fs.access(path.join(process.cwd(), "dist"));
            this.addResult("Build process", true, "Build successful");
          } catch {
            this.addResult(
              "Build process",
              false,
              "Dist directory not created",
            );
          }
        } else {
          this.addResult(
            "Build process",
            false,
            `Build failed: ${errorOutput}`,
          );
        }
        resolve();
      });
    });
  }

  private async testServerVersion(): Promise<void> {
    const pkg = JSON.parse(
      await fs.readFile(path.join(process.cwd(), "package.json"), "utf-8"),
    );

    return new Promise<void>((resolve) => {
      const server = spawn("node", ["dist/index.js"], {
        stdio: "pipe",
        cwd: process.cwd(),
      });
      let output = "";

      const finish = (reported?: string) => {
        clearTimeout(timer);
        server.kill();
        this.addResult(
          "Server version",
          reported === pkg.version,
          `serverInfo.version is ${reported ?? "missing"}, package.json is ${pkg.version}`,
        );
        resolve();
      };
      const timer = setTimeout(() => finish(), 5000);

      server.stdout?.on("data", (data) => {
        output += data.toString();
        const lines = output.split("\n");
        lines.pop(); // drop the incomplete tail
        const reply = lines.find((l) => l.includes('"id":1'));
        if (reply) finish(JSON.parse(reply).result?.serverInfo?.version);
      });

      server.stdin?.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "integration-test", version: "0" },
          },
        })}\n`,
      );
    });
  }

  // generate_image once forwarded only some of its inputs to the handler,
  // silently dropping useGoogleSearch and thinkingLevel. Grounding on
  // the Lite model must be rejected before any API call, so a fake key is enough.
  // Calls a tool with a fake key and expects a rejection that happens before
  // any API call, proving the arguments reached the handler.
  private async testToolCallRejected(
    label: string,
    toolName: string,
    args: object,
    expected: string,
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      const server = spawn("node", ["dist/index.js"], {
        stdio: "pipe",
        cwd: process.cwd(),
        env: {
          ...process.env,
          GEMINI_API_KEY: "fake-key-for-integration-test",
        },
      });
      let output = "";

      const finish = (passed: boolean, message: string) => {
        clearTimeout(timer);
        server.kill();
        this.addResult(label, passed, message);
        resolve();
      };
      const timer = setTimeout(
        () => finish(false, `${toolName}: no reply within 15s`),
        15000,
      );

      server.stdout?.on("data", (data) => {
        output += data.toString();
        const lines = output.split("\n");
        lines.pop(); // drop the incomplete tail
        const reply = lines.find((l) => l.includes('"id":2'));
        if (!reply) return;
        const text = JSON.stringify(JSON.parse(reply));
        const rejected = text.includes(expected);
        finish(
          rejected,
          rejected
            ? `${toolName} rejected as expected`
            : `${toolName} did not reject: ${text.slice(0, 160)}`,
        );
      });

      const send = (msg: object) =>
        server.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
      send({
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "integration-test", version: "0" },
        },
      });
      send({ method: "notifications/initialized" });
      send({
        id: 2,
        method: "tools/call",
        params: { name: toolName, arguments: args },
      });
    });
  }

  // The MCP Registry rejects a publish unless server.json and the npm
  // package agree, and `npm version` does not touch server.json.
  private async testRegistryMetadata(): Promise<void> {
    try {
      const read = async (file: string) =>
        JSON.parse(await fs.readFile(path.join(process.cwd(), file), "utf-8"));
      const pkg = await read("package.json");
      const server = await read("server.json");
      const npmPackage = server.packages?.[0];

      const checks: Array<[string, boolean]> = [
        ["name matches package.json mcpName", server.name === pkg.mcpName],
        [
          "name is in the io.github.fjacquet namespace",
          String(server.name).startsWith("io.github.fjacquet/"),
        ],
        ["version matches package.json", server.version === pkg.version],
        [
          "npm identifier matches package.json name",
          npmPackage?.identifier === pkg.name,
        ],
        [
          "npm package version matches package.json",
          npmPackage?.version === pkg.version,
        ],
        [
          "description fits the 100-character limit",
          typeof server.description === "string" &&
            server.description.length <= 100,
        ],
      ];
      for (const [label, passed] of checks) {
        this.addResult(
          `Registry metadata - ${label}`,
          passed,
          `server.json ${label}${passed ? "" : " (mismatch)"}`,
        );
      }
    } catch (error) {
      this.addResult(
        "Registry metadata",
        false,
        `server.json check failed: ${error}`,
      );
    }
  }

  private async testConfigurationHandling(): Promise<void> {
    try {
      const testConfig = {
        geminiApiKey: "test-api-key-for-integration-testing",
      };

      const configPath = path.join(
        os.homedir(),
        ".nano-banana-config-test.json",
      );

      await fs.writeFile(configPath, JSON.stringify(testConfig, null, 2));
      this.addResult("Configuration - Write", true, "Config file written");

      const configData = await fs.readFile(configPath, "utf-8");
      const parsedConfig = JSON.parse(configData);

      if (parsedConfig.geminiApiKey === testConfig.geminiApiKey) {
        this.addResult(
          "Configuration - Read",
          true,
          "Config file read correctly",
        );
      } else {
        this.addResult("Configuration - Read", false, "Config data mismatch");
      }

      await fs.unlink(configPath);
      this.addResult("Configuration - Cleanup", true, "Test config cleaned up");
    } catch (error) {
      this.addResult(
        "Configuration handling",
        false,
        `Configuration test failed: ${error}`,
      );
    }
  }

  private async testToolSchema(): Promise<void> {
    try {
      const indexPath = path.join(process.cwd(), "src", "index.ts");
      const sourceCode = await fs.readFile(indexPath, "utf-8");

      const requiredElements = [
        "configure_gemini_token",
        "generate_image",
        "edit_image",
        "get_configuration_status",
        "continue_editing",
        "get_last_image_info",
        "GoogleGenAI",
        "gemini-nano-banana-3",
        "gemini-nano-banana-2.1",
        "gemini-3.1-flash-image",
        "gemini-3.1-flash-lite-image",
        "gemini-2.5-flash-image",
        "gemini-3-pro-image",
        "thinkingLevel",
        "background",
        "svg",
        "upscale_image",
      ];

      for (const element of requiredElements) {
        if (sourceCode.includes(element)) {
          this.addResult(`Tool Schema - ${element}`, true, `${element} found`);
        } else {
          this.addResult(
            `Tool Schema - ${element}`,
            false,
            `${element} missing`,
          );
        }
      }

      // Ensure old model name is NOT present
      if (!sourceCode.includes("gemini-2.5-flash-image-preview")) {
        this.addResult(
          "Tool Schema - no old model",
          true,
          "Old model name correctly removed",
        );
      } else {
        this.addResult(
          "Tool Schema - no old model",
          false,
          "Old model name still present",
        );
      }

      const mimeSource = await fs.readFile(
        path.join(process.cwd(), "src", "image-mime.ts"),
        "utf-8",
      );
      const hasMimeTypeLogic =
        mimeSource.includes("mimeTypeForPath") &&
        mimeSource.includes("extensionForMimeType") &&
        mimeSource.includes("image/jpeg") &&
        mimeSource.includes("image/png") &&
        mimeSource.includes("image/gif");

      this.addResult(
        "MIME type handling",
        hasMimeTypeLogic,
        hasMimeTypeLogic ? "MIME type logic found" : "MIME type logic missing",
      );
    } catch (error) {
      this.addResult(
        "Tool Schema validation",
        false,
        `Schema test failed: ${error}`,
      );
    }
  }

  private addResult(name: string, passed: boolean, message: string): void {
    this.results.push({ name, passed, message });
  }

  private printResults(): void {
    console.log("\nIntegration Test Results:");
    console.log("=".repeat(50));

    const passed = this.results.filter((r) => r.passed).length;
    const total = this.results.length;

    this.results.forEach((result) => {
      console.log(`${result.passed ? "PASS" : "FAIL"} ${result.message}`);
    });

    console.log("=".repeat(50));
    console.log(`Results: ${passed}/${total} tests passed`);

    if (passed === total) {
      console.log("All integration tests passed!");
    } else {
      console.log(
        "Some tests failed. Please fix the issues before using the server.",
      );
      process.exit(1);
    }
  }
}

const tester = new IntegrationTester();
tester.runAllTests().catch(console.error);
