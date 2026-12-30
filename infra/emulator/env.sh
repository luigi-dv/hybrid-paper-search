# Points the AWS CLI at the local emulator, and refuses to continue anywhere else.
# Usage: source infra/emulator/env.sh [port] [region]
#   eu-west-1: 9297 (default), eu-central-1: 9397
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE
_dir="$HOME/.aws/emulator/${1:-9297}"
export AWS_ENDPOINT_URL="https://127.0.0.1:${1:-9297}"
export AWS_SHARED_CREDENTIALS_FILE="$_dir/emulator_credentials" AWS_CONFIG_FILE="$_dir/config"
export AWS_CA_BUNDLE="$_dir/ca.pem" NODE_EXTRA_CA_CERTS="$_dir/ca.pem"
export AWS_EC2_METADATA_DISABLED=true AWS_DISABLE_HOST_PREFIX_INJECTION=true
export AWS_REGION="${2:-eu-west-1}" AWS_DEFAULT_REGION="${2:-eu-west-1}" AWS_PAGER=""
if [ "$(aws sts get-caller-identity --query Account --output text)" != "000000000000" ]; then
    echo "not the emulator, stopping" >&2
    exit 1
fi
