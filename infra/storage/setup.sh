#!/bin/sh
# The bucket stays private, and the application's key can use this one bucket and nothing else.
set -eu
mc alias set campus http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
mc mb --ignore-existing "campus/$STORAGE_BUCKET"
mc anonymous set none "campus/$STORAGE_BUCKET"
cat >/tmp/policy.json <<POLICY
{"Version":"2012-10-17","Statement":[
 {"Effect":"Allow","Action":["s3:ListBucket","s3:GetBucketLocation","s3:ListBucketMultipartUploads"],
  "Resource":["arn:aws:s3:::$STORAGE_BUCKET"]},
 {"Effect":"Allow","Action":["s3:GetObject","s3:PutObject","s3:DeleteObject","s3:AbortMultipartUpload","s3:ListMultipartUploadParts"],
  "Resource":["arn:aws:s3:::$STORAGE_BUCKET/*"]}]}
POLICY
mc admin policy create campus campus-app /tmp/policy.json
mc admin user add campus "$STORAGE_ACCESS_KEY" "$STORAGE_SECRET_KEY"
mc admin policy attach campus campus-app --user "$STORAGE_ACCESS_KEY" 2>/dev/null ||
  mc admin user info campus "$STORAGE_ACCESS_KEY" | grep -q campus-app
echo "Bucket $STORAGE_BUCKET is ready and private."
