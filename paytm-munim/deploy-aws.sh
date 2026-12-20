#!/usr/bin/env bash
# Build the image and push it to ECR. Run: AWS_PROFILE=<your-personal-profile> ./deploy-aws.sh
# Then create the App Runner service once (see DEPLOY-AWS.md). Later runs only need this script.
set -euo pipefail

REGION="${AWS_REGION:-ap-south-1}"
REPO="paytm-munim"

ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
echo "Deploying to AWS account $ACCOUNT in $REGION"
read -r -p "Is this your PERSONAL account? (yes/no) " ok
[ "$ok" = "yes" ] || { echo "Stopped."; exit 1; }

aws ecr describe-repositories --repository-names "$REPO" --region "$REGION" >/dev/null 2>&1 \
	|| aws ecr create-repository --repository-name "$REPO" --region "$REGION" >/dev/null

REGISTRY="$ACCOUNT.dkr.ecr.$REGION.amazonaws.com"
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$REGISTRY"

# App Runner runs x86, your Mac is ARM, so build for linux/amd64
docker buildx build --platform linux/amd64 -t "$REGISTRY/$REPO:latest" --push .

echo "Pushed $REGISTRY/$REPO:latest"
