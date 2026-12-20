# Deploy to AWS App Runner (HTTPS, so the mic works)

Use your PERSONAL AWS account, not the office one.

## 1. One-time setup
```bash
aws configure --profile munim        # personal account access key, region ap-south-1
export AWS_PROFILE=munim
aws sts get-caller-identity          # confirm this is your personal account
```

## 2. Build and push the image
```bash
./deploy-aws.sh
```

## 3. Create the service (console, first time only)
App Runner console, region ap-south-1, Create service:
- Source: Container registry, Amazon ECR, image `paytm-munim:latest`
- Deployment: Manual (or Automatic if you want pushes to redeploy)
- ECR access role: create new
- Service name: paytm-munim, Port: 3000
- CPU 0.25 vCPU, Memory 0.5 GB
- Health check: HTTP, path `/health`
- Auto scaling: create a config with min size 1, max size 1 (the data lives in server memory)
- Environment variables (use "Secret" type for the keys, backed by Secrets Manager):
  - OPENROUTER_API_KEY, ELEVENLABS_API_KEY (secrets)
  - OPENROUTER_MODEL = deepseek/deepseek-v4.1-flash-1214
  - APP_PASSWORD = a password you choose (the browser asks for it; username can be anything)

The console prints an HTTPS URL like `https://xxxx.ap-south-1.awsapprunner.com`.

## 4. Update after code changes
```bash
./deploy-aws.sh
```
then App Runner console, Deploy.

## 5. Save money / clean up
Pause or delete the service in the console when the demo is over. Redeploying or restarting resets the data to the seeded 30 days.
